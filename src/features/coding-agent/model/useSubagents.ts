import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CodingAgentScope, CodingAgentSubagent, CodingAgentSubagentPage } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { SubagentEvents } from './subagentEvents'

const activeStates = new Set(['starting', 'running', 'waitingInput', 'waitingApproval'])
const endedStates = new Set(['completed', 'failed', 'interrupted', 'closed'])

type LoadedRoster = Pick<CodingAgentSubagentPage, 'coverage' | 'next_cursor'> & {
  records: Map<string, { value: CodingAgentSubagent; sequence: number }>
}

export function subagentGroup(state: string) {
  if (activeStates.has(state)) return 'active'
  if (endedStates.has(state)) return 'ended'
  return 'unknown'
}

export function useSubagents(api: Pick<CodingAgentGateway, 'subagents'>, scope: CodingAgentScope, root: string, events: SubagentEvents) {
  const live = useSyncExternalStore(events.subscribe, events.snapshot)
  const [page, setPage] = useState<LoadedRoster>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef<AbortController | undefined>(undefined)
  const load = useCallback(async (cursor?: string) => {
    if (!api.subagents) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setFailed(false)
    try {
      const result = await api.subagents(scope, root, cursor, controller.signal)
      if (controller.signal.aborted) return
      setPage(previous => {
        const records = new Map(previous?.records)
        for (const value of result.items) {
          if ((records.get(value.id)?.sequence ?? 0) <= result.sequence) {
            records.set(value.id, { value, sequence: result.sequence })
          }
        }
        return { coverage: result.coverage, next_cursor: result.next_cursor, records }
      })
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [api, scope, root])
  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load, live.refresh])

  const agents = useMemo(() => {
    const candidates = new Map(page?.records)
    for (const [id, record] of live.records) {
      const base = candidates.get(id)
      if (!base || record.sequence > base.sequence) candidates.set(id, record)
    }
    const included = new Map<string, CodingAgentSubagent>()
    for (const [id, { value: agent }] of candidates) {
      // 服务端已逐项核验原生页的祖先；父线程可能落在尚未读取的另一页。
      if (page?.records.has(id)) {
        included.set(id, agent)
        continue
      }
      let parent = agent.parent_id
      for (let depth = 0; parent && depth < 32; depth++) {
        if (parent === root || included.has(parent) || page?.records.has(parent)) {
          included.set(id, agent)
          break
        }
        parent = candidates.get(parent)?.value.parent_id ?? ''
      }
    }
    return included
  }, [page, live.records, root])
  return { agents, loading, failed, coverage: page?.coverage, next: page?.next_cursor, refresh: live.refresh, load }
}
