import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RemoteClient } from '#entities/remote-control'
import type { Script, Run } from '#entities/desktop-workflow'
import type { RemoteWorkflow } from '../api/remoteWorkflow'
import { workflowFailure, type SourceLoadStatus, type WorkflowCatalogStatus, type WorkflowFailure, type WorkflowSession } from './workspace/types'
import { sourceRefreshDelay } from './workflowSources'
import { isRunActive } from './messages'

export interface RunPagination { loading: boolean; failed: boolean; load: () => void }

const pageSize = 100

export function useRemoteWorkflowData(remote: RemoteWorkflow, client: RemoteClient) {
  const [catalog, setCatalog] = useState<{ scripts?: Script[]; error?: WorkflowFailure }>({})
  const [history, setHistory] = useState<{ runs?: Run[]; error?: WorkflowFailure }>({})
  const [sessions, setSessions] = useState<WorkflowSession[]>([])
  const data = useMemo(() => {
    // 未收到首份结果和已确认的空列表不同。轮询失败时保留最近一次成功快照。
    const catalogStatus: WorkflowCatalogStatus = {
      scripts: catalog.scripts ? 'ready' : catalog.error ? 'failed' : 'loading',
      runs: history.runs ? 'ready' : history.error ? 'failed' : 'loading',
    }
    return {
      scripts: catalog.scripts ?? [], runs: history.runs ?? [], sessions, catalogStatus,
      loading: catalogStatus.scripts === 'loading' || catalogStatus.runs === 'loading',
      dataError: catalog.error ?? history.error,
    }
  }, [catalog, history, sessions])
  const [sessionStatus, setSessionStatus] = useState<SourceLoadStatus>('loading')
  const [pagination, setPagination] = useState<RunPagination>()
  const schedule = useRef<() => void>(() => {})
  const reload = useCallback(() => schedule.current(), [])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let records: Run[] = []
    let expanded = false, complete = false, failed = false
    let loadingBefore: string | undefined
    const publishPage = () => {
      const hasMore = records.length >= pageSize && !complete && Number.isSafeInteger(remote.access.revision)
      setPagination(hasMore ? { loading: !!loadingBefore, failed, load: loadEarlier } : undefined)
    }
    async function loadEarlier() {
      const before = records[records.length - 1]?.id
      if (signal.aborted || !before || loadingBefore || complete) return
      loadingBefore = before
      expanded = true
      failed = false
      publishPage()
      try {
        const page = await remote.earlierRuns(before, signal)
        if (signal.aborted || loadingBefore !== before) return
        const seen = new Set(records.map(run => run.id))
        const earlier: Run[] = []
        for (const run of page) {
          if (seen.has(run.id)) continue
          seen.add(run.id)
          earlier.push(run)
        }
        if (!earlier.length && page.length >= pageSize) throw new Error('desktop_invalid_response')
        complete = page.length < pageSize
        records = records.concat(earlier)
        const runs = records
        setHistory(previous => ({ ...previous, runs }))
      } catch {
        if (!signal.aborted && loadingBefore === before) failed = true
      } finally {
        if (!signal.aborted && loadingBefore === before) {
          loadingBefore = undefined
          publishPage()
        }
      }
    }
    function replaceRecent(recent: Run[]) {
      // 翻页后，首屏新增会把旧记录挤出前 100 条。用重叠处衔接，保留已读的尾部。
      const overlap = expanded && recent.length === pageSize ? records.findIndex(run => run.id === recent[pageSize - 1].id) : -1
      if (overlap < 0) {
        records = recent
        loadingBefore = undefined
        expanded = complete = failed = false
      } else {
        const seen = new Set(recent.map(run => run.id))
        records = recent.concat(records.slice(overlap + 1).filter(run => !seen.has(run.id)))
      }
      publishPage()
    }
    let reading = false, queued = false, force = false, lastList = 0, lastSessions = 0
    let timer: ReturnType<typeof setTimeout>
    let indicator: ReturnType<typeof setTimeout> | undefined
    const next = (ms: number) => {
      clearTimeout(timer)
      timer = setTimeout(() => void refresh(), ms)
    }
    async function refreshSessions(now: number) {
      indicator = setTimeout(() => setSessionStatus('loading'), sourceRefreshDelay)
      try {
        const sessions = await remote.sessions(signal)
        if (signal.aborted) return
        lastSessions = now
        setSessions(sessions)
        setSessionStatus('ready')
      } catch {
        if (signal.aborted) return
        // 会话失败在来源列表内提示，不阻塞仍可用的显示器、窗口和流程目录。
        setSessions([])
        setSessionStatus('failed')
      } finally {
        clearTimeout(indicator)
      }
    }
    async function refreshScripts(now: number) {
      try {
        const scripts = await remote.gateway.list(signal)
        if (signal.aborted) return
        lastList = now
        setCatalog({ scripts: scripts ?? [] })
      } catch (error) {
        if (!signal.aborted) setCatalog(previous => ({ ...previous, error: workflowFailure(error) }))
      }
    }
    async function refreshRuns() {
      try {
        const recent = await remote.gateway.listRuns(signal) ?? []
        if (signal.aborted) return
        replaceRecent(recent)
        setHistory({ runs: records })
        return recent
      } catch (error) {
        if (!signal.aborted) setHistory(previous => ({ ...previous, error: workflowFailure(error) }))
      }
    }
    async function refresh() {
      if (reading || signal.aborted) return
      reading = true
      queued = false
      const now = Date.now()
      const scripts = force || now - lastList >= 10000
      const sessions = force || now - lastSessions >= 5000
      force = false
      // 共用轮询与合并调度，哪组数据先到就先更新，慢请求不延长另一组的加载状态。
      const [, recent] = await Promise.all([scripts ? refreshScripts(now) : undefined, refreshRuns(), sessions ? refreshSessions(now) : undefined])
      if (signal.aborted) return
      reading = false
      next(queued ? 150 : recent?.some(run => isRunActive(run.state)) ? 1500 : 5000)
    }
    // 事件只触发合并读取，慢网络下最多排队一次，漏事件由下一次轮询纠正。
    function invalidate() {
      if (queued || signal.aborted) return
      queued = true
      if (!reading) next(150)
    }
    const stop = client.onEvent(event => {
      if (event.type !== 'automation_changed') return
      // 流程保存与运行进度共享通知。合并连续进度，仅在需要时刷新目录。
      if (Date.now() - lastList >= 2000) lastList = 0
      invalidate()
    })
    schedule.current = () => { force = true; invalidate() }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer); clearTimeout(indicator); stop() }
  }, [client, remote])
  return { data, sessionStatus, reload, pagination }
}
