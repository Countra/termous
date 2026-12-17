import { mergeInventoryResponse, mergeSessionSnapshot, type Session } from '#entities/session'

export interface SessionInventoryResponseGuard {
  sessionId: string
  responseSessionId: string
  requestRevision: number
  latestRequestRevision: number
  baselineEventRevision: number
  latestEventRevision: number
  responseObservationRevision?: number
  currentObservationRevision?: number
  aborted: boolean
}

export function shouldApplySessionInventoryResponse(guard: SessionInventoryResponseGuard): boolean {
  return Boolean(
    !guard.aborted &&
      guard.sessionId === guard.responseSessionId &&
      guard.requestRevision === guard.latestRequestRevision &&
      (guard.baselineEventRevision === guard.latestEventRevision ||
        (guard.currentObservationRevision !== undefined && guard.responseObservationRevision !== undefined &&
          guard.responseObservationRevision > guard.currentObservationRevision)),
  )
}

function sessionChangedSince(
  sessionId: string,
  baseline: ReadonlyMap<string, number>,
  latest: ReadonlyMap<string, number>,
): boolean {
  return (baseline.get(sessionId) ?? 0) !== (latest.get(sessionId) ?? 0)
}

export function mergeSessionReloadSnapshot(
  current: Session[],
  incoming: Session[],
  baseline: ReadonlyMap<string, number>,
  latest: ReadonlyMap<string, number>,
): Session[] {
  const currentById = new Map(current.map((session) => [session.id, session]))
  const incomingIds = new Set(incoming.map((session) => session.id))
  const merged: Session[] = []

  incoming.forEach((session) => {
    if (!sessionChangedSince(session.id, baseline, latest)) {
      merged.push(mergeSessionSnapshot(currentById.get(session.id), session))
      return
    }
    const currentSession = currentById.get(session.id)
    if (currentSession) {
      // 终端事件可能只更新尺寸。若清单含有更新的观测结果，仅采纳这部分字段。
      const newer = currentSession.observation_revision !== undefined && session.observation_revision !== undefined &&
        session.observation_revision > currentSession.observation_revision
      merged.push(newer ? mergeInventoryResponse(currentSession, session) : currentSession)
    }
  })
  current.forEach((session) => {
    if (!incomingIds.has(session.id) && sessionChangedSince(session.id, baseline, latest)) {
      merged.push(session)
    }
  })
  return merged
}
