import { TermousApiError } from '#shared/api'
import { mergeInventoryResponse, mergeTerminalState, sessionInventorySignature } from '#entities/session'
import type { FileSession, FileSessionClosureState } from '#entities/file'
import type { SessionCommandGateway } from '../api/runtimeGatewayContracts'
import {
  bumpSessionRevision,
  upsertSession,
  type LoadMode,
} from '../model/appDataState'
import { markHostRecentlyConnected } from '../model/hostRecentState.ts'
import { shouldApplySessionInventoryResponse } from '../model/sessionInventoryState'
import type { LocalShell, Session } from '../model/sessionTypes'
import type { SetAppData, SetRuntimeState } from '../model/runtimeTypes'

interface SessionCommandDependencies {
  sessionApi: SessionCommandGateway
  sessionSnapshot: { current: Session[] }
  fileSessions: FileSession[]
  setData: SetAppData
  setActiveSession: SetRuntimeState<Session | null>
  setFileSessionClosures: SetRuntimeState<Record<string, FileSessionClosureState>>
  sessionEventRevisions: Map<string, number>
  fileSessionEventRevisions: Map<string, number>
  inventoryRequestRevisions: Map<string, number>
  inventoryEventRevisions: Map<string, number>
  inventoryStateSignatures: Map<string, string>
  load: (mode?: LoadMode) => Promise<void>
  supersedeFileSessionRecoveryOperation: (fileSessionId: string) => void
}

export function createSessionCommands({
  sessionApi,
  sessionSnapshot,
  fileSessions,
  setData,
  setActiveSession,
  setFileSessionClosures,
  sessionEventRevisions,
  fileSessionEventRevisions,
  inventoryRequestRevisions,
  inventoryEventRevisions,
  inventoryStateSignatures,
  load,
  supersedeFileSessionRecoveryOperation,
}: SessionCommandDependencies) {
  const commitConnectedSession = (created: Session) => {
    // 创建响应可能比首次已连接快照更晚到达。
    const session = sessionSnapshot.current.find((item) => item.id === created.id) ?? created
    bumpSessionRevision(sessionEventRevisions, session.id)
    inventoryStateSignatures.set(session.id, sessionInventorySignature(session))
    sessionSnapshot.current = upsertSession(sessionSnapshot.current, session)
    setActiveSession(session)
    setData((current) => ({ ...current, sessions: upsertSession(current.sessions, session) }))
    void load('silent')
    return session
  }

  return {
    async connect(hostId: string, cols = 120, rows = 32) {
      const session = await sessionApi.createSession(hostId, cols, rows)
      return commitConnectedSession(session)
    },
    async connectSSHProfile(sshProfileId: string, cols = 120, rows = 32) {
      const session = await sessionApi.createSSHSession({ sshProfileId }, cols, rows)
      return commitConnectedSession(session)
    },
    async openLocalTerminal(shell: LocalShell, cols = 120, rows = 32) {
      const session = await sessionApi.createLocalSession(shell, cols, rows)
      return commitConnectedSession(session)
    },
    async disconnect(sessionId: string) {
      const linkedFileSessionIds = fileSessions
        .filter((session) => session.source_session_id === sessionId)
        .map((session) => session.id)
      try {
        await sessionApi.deleteSession(sessionId)
      } catch (error) {
        if (
          !(error instanceof TermousApiError)
          || error.status !== 404
          || error.code !== 'SESSION_NOT_FOUND'
        ) {
          throw error
        }
      }
      inventoryRequestRevisions.delete(sessionId)
      inventoryEventRevisions.delete(sessionId)
      inventoryStateSignatures.delete(sessionId)
      bumpSessionRevision(sessionEventRevisions, sessionId)
      linkedFileSessionIds.forEach((fileSessionId) => {
        supersedeFileSessionRecoveryOperation(fileSessionId)
        bumpSessionRevision(fileSessionEventRevisions, fileSessionId)
      })
      sessionSnapshot.current = sessionSnapshot.current.filter((session) => session.id !== sessionId)
      const fallbackSession = sessionSnapshot.current[0] ?? null
      setData((current) => ({
        ...current,
        sessions: current.sessions.filter((session) => session.id !== sessionId),
        fileSessions: current.fileSessions.filter((session) => session.source_session_id !== sessionId),
      }))
      setFileSessionClosures((current) => {
        if (!current[sessionId]) {
          return current
        }
        const next = { ...current }
        delete next[sessionId]
        return next
      })
      setActiveSession((current) => (current?.id === sessionId ? fallbackSession : current))
      void load('silent')
    },
    async refreshSessionInventory(sessionId: string, force = false, signal?: AbortSignal) {
      const requestRevision = (inventoryRequestRevisions.get(sessionId) ?? 0) + 1
      inventoryRequestRevisions.set(sessionId, requestRevision)
      const baselineEventRevision = inventoryEventRevisions.get(sessionId) ?? 0
      let refreshed: Session
      try {
        refreshed = await sessionApi.refreshSessionInventory(sessionId, force, { signal })
      } catch (requestError) {
        if (baselineEventRevision !== (inventoryEventRevisions.get(sessionId) ?? 0)) {
          throw new TermousApiError('系统信息状态已由实时事件更新', 'REQUEST_SUPERSEDED', 0)
        }
        throw requestError
      }
      const existing = sessionSnapshot.current.find((item) => item.id === sessionId)
      if (!existing) return refreshed
      if (!shouldApplySessionInventoryResponse({
        sessionId,
        responseSessionId: refreshed.id,
        requestRevision,
        latestRequestRevision: inventoryRequestRevisions.get(sessionId) ?? 0,
        baselineEventRevision,
        latestEventRevision: inventoryEventRevisions.get(sessionId) ?? 0,
        currentObservationRevision: existing.observation_revision,
        responseObservationRevision: refreshed.observation_revision,
        aborted: Boolean(signal?.aborted),
      })) {
        return refreshed
      }
      const merged = mergeInventoryResponse(existing, refreshed)
      if (merged === existing) return existing
      bumpSessionRevision(sessionEventRevisions, sessionId)
      bumpSessionRevision(inventoryEventRevisions, sessionId)
      inventoryStateSignatures.set(sessionId, sessionInventorySignature(merged))
      const nextSessions = upsertSession(sessionSnapshot.current, merged)
      sessionSnapshot.current = nextSessions
      setData((current) => ({ ...current, sessions: nextSessions }))
      setActiveSession((current) => (current?.id === sessionId ? merged : current))
      return merged
    },
    selectSession(sessionId: string) {
      const next = sessionSnapshot.current.find((session) => session.id === sessionId)
      if (next) {
        setActiveSession(next)
      }
    },
    updateSession(sessionId: string, patch: Partial<Session>) {
      const existing = sessionSnapshot.current.find((item) => item.id === sessionId)
      if (!existing) return
      const merged = mergeTerminalState(existing, patch)
      if (merged === existing) return
      sessionSnapshot.current = upsertSession(sessionSnapshot.current, merged)
      bumpSessionRevision(sessionEventRevisions, sessionId)
      const nextInventorySignature = sessionInventorySignature(merged)
      if (inventoryStateSignatures.get(sessionId) !== nextInventorySignature) {
        inventoryStateSignatures.set(sessionId, nextInventorySignature)
        bumpSessionRevision(inventoryEventRevisions, sessionId)
      }
      setActiveSession((current) => (current?.id === sessionId ? merged : current))
      setData((current) => ({
        ...current,
        ...markHostRecentlyConnected(
          current.hosts,
          current.hostAssets,
          current.sessions,
          sessionId,
          merged,
        ),
      }))
    },
  }
}
