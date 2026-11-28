import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { CodingAgentIntegration } from '#common/coding-agent'
import type { SkillSessionTarget } from '#common/contracts'
import type { CodingAgentGateway, CodexMcpChange } from '#entities/coding-agent'

type IntegrationGateway = Pick<CodingAgentGateway, 'integration' | 'subscribeMcpChanges'>

export interface McpIntegrationConfiguration {
  enabled: boolean
  revision: string
  clientRevisions?: ReadonlyMap<string, number>
}

interface McpCheckSnapshot {
  status?: CodingAgentIntegration
  checkedAt?: number
  checking: boolean
  failed: boolean
}

const initial: McpCheckSnapshot = { checking: false, failed: false }
const freshnessMs = 120_000
const maxCachedSessions = 128

class McpCheck {
  private snapshot = initial
  private request?: AbortController
  private active = 0
  private load?: (signal: AbortSignal) => Promise<CodingAgentIntegration>
  private checkedClient?: { id: string; revision: number }
  private readonly listeners = new Set<() => void>()

  constructor(readonly sourceId: string) {}

  readonly getSnapshot = () => this.snapshot
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  get observed() { return this.listeners.size > 0 }

  activate(load: (signal: AbortSignal) => Promise<CodingAgentIntegration>) {
    this.active++
    this.load = load
    this.check(load, false)
    return () => {
      if (--this.active === 0) {
        this.load = undefined
        if (this.request) {
          this.request.abort()
          this.request = undefined
          this.publish({ ...this.snapshot, checking: false })
        }
      }
    }
  }

  clearInactive() {
    if (this.active === 0) this.publish(initial)
  }

  invalidate(clearStatus = false) {
    this.request?.abort()
    this.request = undefined
    this.publish(clearStatus ? initial : { ...this.snapshot, checkedAt: undefined, checking: false })
    if (this.load) this.check(this.load, true)
  }

  acceptStatus(status: CodingAgentIntegration) {
    const current = this.snapshot.status
    if (current?.state === 'available' && current.server_name && current.server_name !== status.server_name && status.state !== 'available') return
    this.request?.abort()
    this.request = undefined
    this.publish({ status, checkedAt: Date.now(), checking: false, failed: false })
  }

  configurationChanged(change: CodexMcpChange) {
    const status = this.snapshot.status
    if (change.sourceId === this.sourceId && (change.clientId
      ? change.clientId === status?.client_id
      : status?.state !== 'available' || !status.server_name || status.server_name === change.name)) {
      this.invalidate()
    }
  }

  syncClientRevision(id: string, revision: number) {
    if (this.checkedClient?.id === id && this.checkedClient.revision === revision) return
    this.checkedClient = { id, revision }
    const status = this.snapshot.status
    // 已确认授权发生变化时，探测失败也不能把旧的可用状态当作有效缓存。
    if (status?.client_id === id && (revision === 0 || (status.client_revision ?? 0) < revision)) this.invalidate(true)
  }

  check(load: (signal: AbortSignal) => Promise<CodingAgentIntegration>, force: boolean) {
    if (!this.active || this.request) return
    const previous = this.snapshot
    // 仅在重新进入时判断缓存是否过期，停留在会话中不轮询。
    if (!force && previous.checkedAt !== undefined && Date.now() - previous.checkedAt < freshnessMs) return
    const controller = new AbortController()
    this.request = controller
    this.publish({ ...previous, checking: true })
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return
      try {
        const status = await load(controller.signal)
        if (this.request !== controller) return
        this.request = undefined
        this.publish({ status, checkedAt: Date.now(), checking: false, failed: false })
      } catch {
        if (this.request !== controller) return
        this.request = undefined
        this.publish({ ...previous, checkedAt: Date.now(), checking: false, failed: true })
      }
    })
  }

  private publish(snapshot: McpCheckSnapshot) {
    if (this.snapshot === snapshot) return
    this.snapshot = snapshot
    for (const listener of this.listeners) listener()
  }
}

const caches = new WeakMap<IntegrationGateway, Map<string, McpCheck>>()

function checkFor(gateway: IntegrationGateway, key: string, sourceId: string) {
  let entries = caches.get(gateway)
  if (!entries) {
    entries = new Map()
    caches.set(gateway, entries)
    const subscribed = entries
    gateway.subscribeMcpChanges?.(change => subscribed.forEach(check => check.configurationChanged(change)))
  }
  const check = entries.get(key) ?? new McpCheck(sourceId)
  entries.delete(key)
  entries.set(key, check)
  if (entries.size > maxCachedSessions) {
    for (const [oldKey, entry] of entries) {
      if (oldKey === key || entry.observed) continue
      entries.delete(oldKey)
      break
    }
  }
  return check
}

export function useCodingAgentMcpStatus(gateway: IntegrationGateway, target: SkillSessionTarget, loaded: boolean, active: boolean, configuration?: McpIntegrationConfiguration | null) {
  const { session_id, engine_id, source_id, generation } = target
  const key = JSON.stringify([engine_id, source_id, generation, session_id, configuration?.revision])
  const check = useMemo(() => checkFor(gateway, key, source_id), [gateway, key, source_id])
  const snapshot = useSyncExternalStore(check.subscribe, check.getSnapshot)
  const inspect = gateway.integration
  const canCheck = active && loaded && Boolean(inspect) && configuration !== null && configuration?.enabled !== false
  const load = useCallback((signal: AbortSignal) => inspect!.call(gateway, { source_id, generation }, session_id, 'mcp', false, signal),
    [inspect, gateway, session_id, source_id, generation])

  useEffect(() => {
    if (!loaded) check.clearInactive()
    if (canCheck) return check.activate(load)
  }, [canCheck, check, load, loaded])

  const clientId = snapshot.status?.client_id
  const revision = clientId && configuration?.clientRevisions ? configuration.clientRevisions.get(clientId) ?? 0 : undefined
  useEffect(() => {
    if (clientId && revision !== undefined) check.syncClientRevision(clientId, revision)
  }, [check, clientId, revision])

  return {
    ...snapshot, canCheck,
    refresh: () => { if (canCheck) check.check(load, true) },
    acceptStatus: (status: CodingAgentIntegration) => { if (canCheck) check.acceptStatus(status) },
  }
}
