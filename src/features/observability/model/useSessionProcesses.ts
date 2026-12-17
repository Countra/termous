import { useCallback, useMemo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type {
  RemoteProcessDetail,
  RemoteProcessListResult,
  RemoteProcessQuery,
  RemoteProcessSort,
  RemoteProcessTerminateResult,
  RemoteProcessTerminateSignal,
} from '#entities/observability'
import { observationSessionKey, type ObservabilityReader, type ObservabilitySessionContext } from './contracts'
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
  appliedPort?: number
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
  api: ObservabilityReader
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
  const activeKeyRef = useRef('')
  const [states, setStates] = useState<Record<string, SessionProcessState>>({})
  const sessionId = session?.id ?? ''
  const sessionKey = session ? observationSessionKey(session) : ''
  const runtime = session?.ssh_runtime
  const declared = processCapabilities(runtime)
  const capabilities = useMemo(() => api.terminateSessionProcess || !declared.terminate
    ? declared : { ...declared, terminate: false }, [api, declared])
  const defaultSort = capabilities.default_sort
  const supported = Boolean(sessionId && session?.kind === 'ssh' && session.status === 'connected' &&
    supportsSessionTool(runtime, 'processes'))
  const defaultQuery = useMemo(() => ({ ...defaultProcessQuery, sort: defaultSort }), [defaultSort])
  const currentState = supported ? states[sessionKey] ?? { ...emptyProcessState, query: defaultQuery } : emptyProcessState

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
      return { ...current, [id]: next }
    })
  }, [defaultQuery])

  useLayoutEffect(() => {
    statesRef.current = states
  }, [states])

  useLayoutEffect(
    () => () => {
      activeKeyRef.current = ''
      listAbortRef.current?.abort()
      detailAbortRef.current?.abort()
      listAbortRef.current = null
      detailAbortRef.current = null
    },
    [],
  )

  useLayoutEffect(() => {
    const previousKey = activeKeyRef.current
    const nextKey = enabled && supported ? sessionKey : ''
    if (previousKey === nextKey) {
      return
    }

    listAbortRef.current?.abort()
    detailAbortRef.current?.abort()
    listAbortRef.current = null
    detailAbortRef.current = null

    activeKeyRef.current = nextKey
    // 离开面板后只保留筛选条件和在途写操作，不缓存进程列表或详情里的命令行。
    if (previousKey) {
      updateSessionState(previousKey, (current) => ({
        ...createProcessState(current.query), terminatingPid: current.terminatingPid,
      }))
    }
  }, [enabled, sessionKey, supported, updateSessionState])

  const updateQuery = useCallback(
    (patch: Partial<SessionProcessQueryState>) => {
      updateSessionState(sessionKey, (current) => ({
        ...current,
        query: { ...current.query, ...patch },
      }))
    },
    [sessionKey, updateSessionState],
  )

  const resetQuery = useCallback(() => {
    updateSessionState(sessionKey, (current) => ({
      ...current,
      query: { ...defaultQuery },
    }))
  }, [defaultQuery, sessionKey, updateSessionState])

  const refreshList = useCallback(async (queryOverride?: SessionProcessQueryState) => {
    if (!supported || !enabled || !sessionId || activeKeyRef.current !== sessionKey) {
      return
    }
    listAbortRef.current?.abort()
    const controller = new AbortController()
    listAbortRef.current = controller
    const query = buildProcessQuery(queryOverride ?? statesRef.current[sessionKey]?.query ?? defaultQuery, capabilities)
    // 应用新筛选或排序时移除旧结果，避免用户点击旧行取消新条件下的列表请求。
    updateSessionState(sessionKey, (current) => ({
      ...current, loading: true, error: null,
      list: queryOverride ? null : current.list,
      lastUpdatedAt: queryOverride ? '' : current.lastUpdatedAt,
    }))
    try {
      const list = await api.sessionProcesses(sessionId, query, { signal: controller.signal })
      if (listAbortRef.current !== controller) {
        return
      }
      updateSessionState(sessionKey, (current) => ({
        ...current,
        list,
        appliedPort: query.port,
        loading: false,
        error: null,
        lastUpdatedAt: list.collected_at,
      }))
    } catch (error) {
      if (listAbortRef.current !== controller) {
        return
      }
      const message = error instanceof Error ? error.message.trim() : ''
      updateSessionState(sessionKey, (current) => ({ ...current, loading: false, list: null, error: message, lastUpdatedAt: '' }))
    } finally {
      if (listAbortRef.current === controller) {
        listAbortRef.current = null
      }
    }
  }, [api, capabilities, defaultQuery, enabled, sessionId, sessionKey, supported, updateSessionState])

  const selectProcess = useCallback(
    async (pid: number) => {
      if (!supported || !enabled || !sessionId || activeKeyRef.current !== sessionKey) {
        return
      }
      listAbortRef.current?.abort()
      listAbortRef.current = null
      detailAbortRef.current?.abort()
      const controller = new AbortController()
      detailAbortRef.current = controller
      updateSessionState(sessionKey, (current) => ({
        ...current,
        selectedPid: pid,
        loading: false,
        detail: current.detail?.summary.pid === pid ? current.detail : null,
        detailLoading: true,
        detailError: null,
      }))
      try {
        const detail = await api.sessionProcessDetail(sessionId, pid, { signal: controller.signal })
        if (detailAbortRef.current !== controller) {
          return
        }
        if (detail.summary.pid !== pid) {
          updateSessionState(sessionKey, (current) => ({ ...current, detail: null, detailLoading: false, detailError: '' }))
          return
        }
        updateSessionState(sessionKey, (current) => ({ ...current, detail, detailLoading: false, detailError: null }))
      } catch (error) {
        if (detailAbortRef.current !== controller) {
          return
        }
        const message = error instanceof Error ? error.message.trim() : ''
        updateSessionState(sessionKey, (current) => ({ ...current, detail: null, detailLoading: false, detailError: message }))
      } finally {
        if (detailAbortRef.current === controller) {
          detailAbortRef.current = null
        }
      }
    },
    [api, enabled, sessionId, sessionKey, supported, updateSessionState],
  )

  const clearSelection = useCallback(() => {
    if (activeKeyRef.current !== sessionKey) return
    detailAbortRef.current?.abort()
    detailAbortRef.current = null
    updateSessionState(sessionKey, (current) => ({
      ...current,
      selectedPid: null,
      detail: null,
      detailLoading: false,
      detailError: null,
    }))
  }, [sessionKey, updateSessionState])

  const selectedPid = currentState.selectedPid
  const refresh = useCallback((query?: SessionProcessQueryState) => (
    selectedPid === null ? refreshList(query) : selectProcess(selectedPid)
  ), [refreshList, selectProcess, selectedPid])

  const terminateProcess = useCallback(
    async (pid: number, signal: RemoteProcessTerminateSignal = 'term'): Promise<RemoteProcessTerminateResult | null> => {
      if (!supported || !enabled || !sessionId || !api.terminateSessionProcess || !capabilities.terminate || activeKeyRef.current !== sessionKey) {
        return null
      }
      updateSessionState(sessionKey, (current) => ({ ...current, terminatingPid: pid }))
      try {
        const result = await api.terminateSessionProcess(sessionId, pid, signal)
        if (activeKeyRef.current === sessionKey && result.attempted &&
          statesRef.current[sessionKey]?.selectedPid === pid) {
          clearSelection()
          await refreshList()
        } else if (activeKeyRef.current === sessionKey && !statesRef.current[sessionKey]?.selectedPid) {
          await refreshList()
        } else {
          updateSessionState(sessionKey, (current) => ({
            ...current,
            list: null,
            lastUpdatedAt: '',
          }))
        }
        return result
      } finally {
        updateSessionState(sessionKey, (current) => ({ ...current, terminatingPid: null }))
      }
    },
    [api, enabled, clearSelection, refreshList, sessionId, sessionKey, supported, updateSessionState, capabilities.terminate],
  )

  useEffect(() => {
    if (!enabled || !supported || selectedPid !== null || currentState.list || currentState.loading || currentState.error !== null) {
      return
    }
    void refresh()
  }, [currentState.error, currentState.list, currentState.loading, enabled, refresh, selectedPid, supported])

  // 清单快照会重建能力对象，定时器只随采集目标和间隔变化，执行时读取最新查询。
  const refreshOnTick = useEffectEvent(() => {
    if (!listAbortRef.current && !detailAbortRef.current && currentState.terminatingPid === null) void refresh()
  })
  useEffect(() => {
    if (!enabled || !supported || currentState.query.autoRefreshSeconds === 0) {
      return undefined
    }
    const timer = window.setInterval(() => refreshOnTick(), currentState.query.autoRefreshSeconds * 1000)
    return () => window.clearInterval(timer)
  }, [currentState.query.autoRefreshSeconds, enabled, sessionKey, supported])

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
