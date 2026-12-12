import { useCallback, useMemo, useEffect, useEffectEvent, useRef, useState } from 'react'
import type {
  RemoteProcessDetail,
  RemoteProcessListResult,
  RemoteProcessQuery,
  RemoteProcessSort,
  RemoteProcessTerminateResult,
  RemoteProcessTerminateSignal,
} from '#entities/observability'
import type { ObservabilityGateway, ObservabilitySessionContext } from './contracts'
import { processCapabilities, supportsSessionTool } from '#entities/session'

export type ProcessAutoRefreshSeconds = 0 | 5 | 10 | 30

export interface SessionProcessQueryState {
  text: string
  pid: string
  port: string
  sort: RemoteProcessSort
  limit: number
  autoRefreshSeconds: ProcessAutoRefreshSeconds
}

export interface SessionProcessState {
  query: SessionProcessQueryState
  list: RemoteProcessListResult | null
  detail: RemoteProcessDetail | null
  selectedPid: number | null
  loading: boolean
  detailLoading: boolean
  terminatingPid: number | null
  error: string | null
  detailError: string | null
  lastUpdatedAt: string
}

interface UseSessionProcessesOptions {
  api: ObservabilityGateway
  session: ObservabilitySessionContext | null
  enabled: boolean
}

export const defaultProcessQuery: SessionProcessQueryState = {
  text: '',
  pid: '',
  port: '',
  sort: 'cpu',
  limit: 100,
  autoRefreshSeconds: 0,
}

const emptyProcessState: SessionProcessState = {
  query: defaultProcessQuery,
  list: null,
  detail: null,
  selectedPid: null,
  loading: false,
  detailLoading: false,
  terminatingPid: null,
  error: null,
  detailError: null,
  lastUpdatedAt: '',
}

function createProcessState(query: SessionProcessQueryState): SessionProcessState {
  return {
    ...emptyProcessState,
    query: { ...query },
  }
}

export function useSessionProcesses({ api, session, enabled }: UseSessionProcessesOptions) {
  const statesRef = useRef<Record<string, SessionProcessState>>({})
  const listAbortRef = useRef<AbortController | null>(null)
  const detailAbortRef = useRef<AbortController | null>(null)
  const listRevisionRef = useRef<Record<string, number>>({})
  const detailRevisionRef = useRef<Record<string, number>>({})
  const activeSessionIdRef = useRef('')
  const [states, setStates] = useState<Record<string, SessionProcessState>>({})
  const sessionId = session?.id ?? ''
  const runtime = session?.ssh_runtime
  const capabilities = processCapabilities(runtime)
  const defaultSort = capabilities.default_sort
  const supported = Boolean(sessionId && session?.kind === 'ssh' && session.status === 'connected' &&
    supportsSessionTool(runtime, 'processes'))
  const defaultQuery = useMemo(() => ({ ...defaultProcessQuery, sort: defaultSort }), [defaultSort])
  const currentState = supported ? states[sessionId] ?? { ...emptyProcessState, query: defaultQuery } : emptyProcessState

  const updateSessionState = useCallback((id: string, updater: (current: SessionProcessState) => SessionProcessState) => {
    if (!id) {
      return
    }
    setStates((current) => {
      const previous = current[id] ?? createProcessState(defaultQuery)
      const next = updater(previous)
      if (next === previous) {
        return current
      }
      const nextStates = { ...current, [id]: next }
      statesRef.current = nextStates
      return nextStates
    })
  }, [defaultQuery])

  useEffect(() => {
    statesRef.current = states
  }, [states])

  useEffect(
    () => () => {
      activeSessionIdRef.current = ''
      listAbortRef.current?.abort()
      detailAbortRef.current?.abort()
    },
    [],
  )

  useEffect(() => {
    const previousSessionId = activeSessionIdRef.current
    const nextSessionId = enabled && supported ? sessionId : ''
    if (previousSessionId === nextSessionId) {
      return
    }

    listAbortRef.current?.abort()
    detailAbortRef.current?.abort()
    listAbortRef.current = null
    detailAbortRef.current = null

    const invalidatedSessionIds = new Set([previousSessionId, sessionId].filter(Boolean))
    invalidatedSessionIds.forEach((id) => {
      listRevisionRef.current[id] = (listRevisionRef.current[id] ?? 0) + 1
      detailRevisionRef.current[id] = (detailRevisionRef.current[id] ?? 0) + 1
      updateSessionState(id, (current) => {
        if (!current.loading && !current.detailLoading) {
          return current
        }
        return { ...current, loading: false, detailLoading: false, selectedPid: current.detailLoading ? null : current.selectedPid }
      })
    })
    activeSessionIdRef.current = nextSessionId
  }, [enabled, sessionId, supported, updateSessionState])

  const updateQuery = useCallback(
    (patch: Partial<SessionProcessQueryState>) => {
      updateSessionState(sessionId, (current) => ({
        ...current,
        query: { ...current.query, ...patch },
      }))
    },
    [sessionId, updateSessionState],
  )

  const resetQuery = useCallback(() => {
    updateSessionState(sessionId, (current) => ({
      ...current,
      query: { ...defaultQuery },
    }))
  }, [defaultQuery, sessionId, updateSessionState])

  const refresh = useCallback(async (queryOverride?: SessionProcessQueryState) => {
    if (!supported || !enabled || !sessionId) {
      return
    }
    const revision = (listRevisionRef.current[sessionId] ?? 0) + 1
    listRevisionRef.current[sessionId] = revision
    listAbortRef.current?.abort()
    const controller = new AbortController()
    listAbortRef.current = controller
    const query = buildProcessQuery(queryOverride ?? statesRef.current[sessionId]?.query ?? defaultQuery, capabilities)
    updateSessionState(sessionId, (current) => ({ ...current, loading: true, error: null }))
    try {
      const list = await api.sessionProcesses(sessionId, query, { signal: controller.signal })
      if (listRevisionRef.current[sessionId] !== revision) {
        return
      }
      updateSessionState(sessionId, (current) => ({
        ...current,
        list,
        loading: false,
        error: null,
        lastUpdatedAt: list.collected_at,
      }))
    } catch (error) {
      if (listRevisionRef.current[sessionId] !== revision) {
        return
      }
      const message = error instanceof Error ? error.message.trim() : ''
      if (controller.signal.aborted) {
        updateSessionState(sessionId, (current) => ({ ...current, loading: false }))
        return
      }
      updateSessionState(sessionId, (current) => ({ ...current, loading: false, error: message }))
    } finally {
      if (listAbortRef.current === controller) {
        listAbortRef.current = null
      }
    }
  }, [api, capabilities, defaultQuery, enabled, sessionId, supported, updateSessionState])

  const selectProcess = useCallback(
    async (pid: number) => {
      if (!supported || !enabled || !sessionId) {
        return
      }
      const revision = (detailRevisionRef.current[sessionId] ?? 0) + 1
      detailRevisionRef.current[sessionId] = revision
      detailAbortRef.current?.abort()
      const controller = new AbortController()
      detailAbortRef.current = controller
      updateSessionState(sessionId, (current) => ({
        ...current,
        selectedPid: pid,
        detail: null,
        detailLoading: true,
        detailError: null,
      }))
      try {
        const detail = await api.sessionProcessDetail(sessionId, pid, { signal: controller.signal })
        if (detailRevisionRef.current[sessionId] !== revision) {
          return
        }
        if (detail.summary.pid !== pid) {
          updateSessionState(sessionId, (current) => ({ ...current, detailLoading: false, detailError: '' }))
          return
        }
        updateSessionState(sessionId, (current) => ({ ...current, detail, detailLoading: false, detailError: null }))
      } catch (error) {
        if (detailRevisionRef.current[sessionId] !== revision) {
          return
        }
        const message = error instanceof Error ? error.message.trim() : ''
        if (controller.signal.aborted) {
          updateSessionState(sessionId, (current) => ({ ...current, detailLoading: false }))
          return
        }
        updateSessionState(sessionId, (current) => ({ ...current, detailLoading: false, detailError: message }))
      } finally {
        if (detailAbortRef.current === controller) {
          detailAbortRef.current = null
        }
      }
    },
    [api, enabled, sessionId, supported, updateSessionState],
  )

  const clearSelection = useCallback(() => {
    if (activeSessionIdRef.current !== sessionId) return
    detailRevisionRef.current[sessionId] = (detailRevisionRef.current[sessionId] ?? 0) + 1
    detailAbortRef.current?.abort()
    detailAbortRef.current = null
    updateSessionState(sessionId, (current) => ({
      ...current,
      selectedPid: null,
      detail: null,
      detailLoading: false,
      detailError: null,
    }))
  }, [sessionId, updateSessionState])

  const terminateProcess = useCallback(
    async (pid: number, signal: RemoteProcessTerminateSignal = 'term'): Promise<RemoteProcessTerminateResult | null> => {
      if (!supported || !enabled || !sessionId || !capabilities.terminate || activeSessionIdRef.current !== sessionId) {
        return null
      }
      updateSessionState(sessionId, (current) => ({ ...current, terminatingPid: pid }))
      try {
        const targetSessionId = sessionId
        const result = await api.terminateSessionProcess(targetSessionId, pid, signal)
        if (activeSessionIdRef.current === targetSessionId) {
          await refresh()
        } else {
          updateSessionState(targetSessionId, (current) => ({
            ...current,
            list: null,
            lastUpdatedAt: '',
          }))
        }
        return result
      } finally {
        updateSessionState(sessionId, (current) => ({ ...current, terminatingPid: null }))
      }
    },
    [api, enabled, refresh, sessionId, supported, updateSessionState, capabilities.terminate],
  )

  useEffect(() => {
    if (!enabled || !supported || currentState.list || currentState.loading || currentState.error !== null) {
      return
    }
    void refresh()
  }, [currentState.error, currentState.list, currentState.loading, enabled, refresh, supported])

  // 清单快照会重建能力对象，定时器只随采集目标和间隔变化，执行时读取最新查询。
  const refreshOnTick = useEffectEvent(() => {
    if (!listAbortRef.current) void refresh()
  })
  useEffect(() => {
    if (!enabled || !supported || currentState.query.autoRefreshSeconds === 0) {
      return undefined
    }
    const timer = window.setInterval(() => refreshOnTick(), currentState.query.autoRefreshSeconds * 1000)
    return () => window.clearInterval(timer)
  }, [currentState.query.autoRefreshSeconds, enabled, sessionId, supported])

  return {
    ...currentState,
    defaultQuery,
    capabilities,
    supported,
    refresh,
    updateQuery,
    resetQuery,
    selectProcess,
    clearSelection,
    terminateProcess,
  }
}

function buildProcessQuery(query: SessionProcessQueryState, capabilities: ReturnType<typeof processCapabilities>): RemoteProcessQuery {
  return {
    query: query.text,
    pid: parsePositiveInt(query.pid),
    port: capabilities.port_filter ? parsePositiveInt(query.port) : undefined,
    sort: capabilities.sort_options.includes(query.sort) ? query.sort : capabilities.default_sort,
    limit: query.limit,
  }
}

function parsePositiveInt(value: string): number | undefined {
  const trimmed = value.trim()
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return undefined
  }
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined
}
