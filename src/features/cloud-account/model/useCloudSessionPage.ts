import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { CloudSessionEntry, CloudSessionPage } from '#common/contracts'
import { cloudDeadlineRemaining, type CloudGateway } from '#entities/cloud'
import { TermousApiError } from '#shared/api'
import { useCloudChanges } from './useCloudChanges'
import { useCloudReconnect } from './useCloudReconnect'

const firstPage = ['']

interface SessionView {
  cursors: string[]
  phase: 'loading' | 'ready' | 'error' | 'unavailable'
  page?: CloudSessionPage
  revokedId?: string
}

interface ReadScope {
  api: CloudGateway
  generation: string
  view: SessionView
  request?: AbortController
}

function deadline(entry: CloudSessionEntry) {
  return entry.state === 'active' ? entry.valid_until ?? entry.expires_at : entry.history_expires_at
}

function visibleEntries(page: CloudSessionPage, revokedId?: string) {
  return page.items.filter(entry => entry.id !== revokedId && (entry.state === 'active' || !entry.history_expires_at
    || cloudDeadlineRemaining(page, entry.history_expires_at) > 0))
}

function nextCursor(view: SessionView) {
  const next = view.page?.next
  return view.phase === 'ready' && view.page?.has_more && next && !view.cursors.includes(next) ? next : undefined
}

export function useCloudSessionPage(api: CloudGateway, generation: string, refreshRevision: number) {
  const scopeRef = useRef<ReadScope>(undefined)
  const [result, setResult] = useState<{ scope: ReadScope; view: SessionView }>()
  const [deadlineRevision, updateDeadlines] = useReducer((value: number) => value + 1, 0)
  const getScope = useCallback(() => {
    const scope = scopeRef.current
    const status = api.getStatus()
    if (scope?.api === api && scope.generation === generation && status?.authenticated && status.generation === generation) return scope
  }, [api, generation])

  const publish = useCallback((scope: ReadScope, view: SessionView) => {
    scope.view = view
    setResult({ scope, view })
  }, [])

  const read = useCallback(async function read(cursors?: string[]) {
    const scope = getScope()
    if (!scope) return
    const view: SessionView = cursors ? { cursors, phase: 'loading' } : { ...scope.view, phase: 'loading' }
    scope.request?.abort()
    const controller = new AbortController()
    scope.request = controller
    const isCurrent = () => !controller.signal.aborted && scope.request === controller && getScope() === scope
    publish(scope, view)
    try {
      const page = await api.sessionPage(generation, view.cursors[view.cursors.length - 1], controller.signal)
      if (!isCurrent()) return
      if (view.cursors.length > 1 && visibleEntries(page).length === 0) {
        void read(firstPage)
        return
      }
      publish(scope, { cursors: view.cursors, page, phase: 'ready' })
    } catch (cause) {
      if (!isCurrent()) return
      if (cause instanceof TermousApiError && cause.code === 'CLOUD_SESSIONS_PAGE_UNAVAILABLE') {
        publish(scope, { cursors: firstPage, phase: 'unavailable' })
      } else {
        publish(scope, { ...view, phase: 'error' })
      }
    } finally {
      if (scope.request === controller) scope.request = undefined
    }
  }, [api, generation, getScope, publish])

  const refresh = useCallback(() => { void read() }, [read])
  useEffect(() => {
    const scope: ReadScope = { api, generation, view: { cursors: firstPage, phase: 'loading' } }
    scopeRef.current = scope
    return () => {
      scope.request?.abort()
      scopeRef.current = undefined
    }
  }, [api, generation])
  useEffect(refresh, [refresh, refreshRevision])
  useCloudChanges(api, generation, ['sessions', 'devices', 'workspaces', 'mfa'], refresh)
  useCloudReconnect(api, generation, refresh)

  const view = result?.scope.api === api && result.scope.generation === generation ? result.view : undefined
  const page = view?.page
  const isLaterPage = (view?.cursors.length ?? 1) > 1
  useEffect(() => {
    if (!page) return
    const delays = page.items.map(entry => cloudDeadlineRemaining(page, deadline(entry))).filter(remaining => remaining > 0)
    if (delays.length === 0) return
    // 仅唤醒最近的截止点，设备时间变更不会延长会话记录的展示期限。
    let timer: ReturnType<typeof setTimeout>
    const wakeAt = performance.now() + Math.min(...delays)
    const wake = () => {
      const remaining = wakeAt - performance.now()
      if (remaining > 0) {
        timer = setTimeout(wake, Math.min(remaining + 1, 2_147_483_647))
        return
      }
      if (getScope()?.view.page !== page) return
      updateDeadlines()
      if (isLaterPage && !visibleEntries(page).length) void read(firstPage)
      else refresh()
    }
    wake()
    return () => clearTimeout(timer)
  }, [page, isLaterPage, deadlineRevision, getScope, read, refresh])

  function move(direction: 'previous' | 'next') {
    const scope = getScope()
    if (!scope) return
    const current = scope.view
    const next = nextCursor(current)
    if (direction === 'previous' && current.cursors.length > 1) void read(current.cursors.slice(0, -1))
    if (direction === 'next' && next) void read([...current.cursors, next])
  }

  function canRevoke(id: string) {
    const current = getScope()?.view
    if (current?.phase !== 'ready' || current.revokedId === id || !current.page) return false
    const entry = current.page.items.find(item => item.id === id)
    return Boolean(entry && entry.state === 'active' && !entry.current && cloudDeadlineRemaining(current.page, deadline(entry)) > 0)
  }

  function acknowledgeRevocation(id: string) {
    const scope = getScope()
    if (!scope) return false
    // 撤销成功后立即屏蔽旧记录，补读失败也不能再次提交同一次撤销。
    publish(scope, { ...scope.view, revokedId: id })
    refresh()
    return true
  }

  return {
    entries: page ? visibleEntries(page, view?.revokedId).map(entry => ({
      entry,
      verifying: entry.state === 'active' && cloudDeadlineRemaining(page, deadline(entry)) === 0,
    })) : [],
    phase: view?.phase ?? 'loading',
    pageNumber: view?.cursors.length ?? 1,
    hasPrevious: isLaterPage,
    hasNext: Boolean(view && nextCursor(view)),
    refresh, move, canRevoke, acknowledgeRevocation,
  }
}
