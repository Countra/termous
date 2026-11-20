import { codingAgentViewPrefix } from './timeline'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CodingAgentSessionMetadata } from './sessionMetadata'
import { CodingAgentSessionState } from './sessionState'
import { CodingAgentDraftStore } from './draftStore'
import { CodingAgentSettingsUpdates, inheritSessionSettings } from './executionSettings'
import { TermousApiError } from '#shared/api'
import { CodingAgentPendingOperation, submitCodingAgentCommand } from './operation'
import type { CodingAgentGateway, CodingAgentHistoryWindow, CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import { mergeCodingAgentItems, mergeCodingAgentTurns, uniqueCodingAgentSessions, refreshHistory, extendHistory, readNewerHistory } from '#entities/coding-agent'
import { codingAgentEngineId, codingAgentSourceKey } from '#common/coding-agent'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentModel, CodingAgentOperation, CodingAgentScope, CodingAgentSession, CodingAgentSettings, CodingAgentSnapshot, CodingAgentUsage, CodingAgentSettingsPatch } from '#common/coding-agent'

interface Presentation { target?: { engine_id?: string; source_id: string; session_id: string }; sourceId: string; selected: string; histories: Map<string, CodingAgentHistoryWindow>; drafts: CodingAgentDraftStore; operations: Map<string, CodingAgentOperation>; processViews: Map<string, boolean> }
interface SessionInspection { scope: CodingAgentScope; session: CodingAgentSession; sequence: number; settingsVersion: number }
const presentations = new WeakMap<CodingAgentGateway, Presentation>()
const empty: CodingAgentSnapshot = { connection: { source_id: '', generation: '', state: 'disconnected', capabilities: {} }, sequence: 0, sessions: [], interactions: [], closing: false }

function sameScope(a: CodingAgentScope, b: CodingAgentScope) {
  return a.generation === b.generation && codingAgentSourceKey(a) === codingAgentSourceKey(b)
}

export function useCodingAgent(api: CodingAgentGateway, target?: { engine_id?: string; source_id: string; session_id: string }, workspaceApi?: CodingAgentWorkspaceGateway, preferencesVersion = 0) {
  const presentation = useRef<Presentation>(presentations.get(api) ?? { sourceId: '', selected: '', histories: new Map(), drafts: new CodingAgentDraftStore(), operations: new Map(), processViews: new Map() })
  const [operations, setOperations] = useState([...presentation.current.operations.values()])
  const [snapshot, setSnapshot] = useState(empty)
  const [initialized, setInitialized] = useState(false)
  const [startupError, setStartupError] = useState<string>()
  const [snapshotAttempt, setSnapshotAttempt] = useState(0)
  const current = useRef(snapshot)
  const metadataUpdates = useRef(new CodingAgentSessionMetadata())
  const settingsUpdates = useRef(new CodingAgentSettingsUpdates())
  // 命令回执不一定推进事件水位，参数使用独立的本地顺序保护并发读取。
  const settingsVersion = useRef(0)
  const statusUpdates = useRef(new CodingAgentSessionState())
  const [selected, setSelected] = useState(presentation.current.selected)
  const selectedRef = useRef(selected)
  const selectionVersion = useRef(0)
  const [selectedSession, setSelectedSession] = useState<CodingAgentSession>()
  const commandBusy = useRef(false)
  const activeResumes = useRef(new Set<string>())
  const [resuming, setResuming] = useState<string[]>([])
  const settingsBusy = useRef(false)
  const targetConsumed = useRef<typeof target>(presentation.current.target)
  const [sessions, setSessions] = useState<CodingAgentSession[]>([])
  const [next, setNext] = useState<string>()
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [historyRevision, setHistoryRevision] = useState(0)
  const [history, setHistory] = useState<CodingAgentHistoryWindow>()
  const [models, setModels] = useState<CodingAgentModel[]>([])
  const [settings, setSettings] = useState<{ revision: number; value: CodingAgentSettings }>()
  const [settingsAttempt, setSettingsAttempt] = useState(0)
  const settingsRequest = useMemo(() => ({ api, preferencesVersion, settingsAttempt }), [api, preferencesVersion, settingsAttempt])
  const [settingsRead, setSettingsRead] = useState<{ request: typeof settingsRequest; error?: string }>()
  const latestSettingsRead = settingsRead?.request === settingsRequest ? settingsRead : undefined
  const retrySettings = () => setSettingsAttempt(value => value + 1)
  const retryStartup = () => {
    setStartupError(undefined)
    setError('')
    setSnapshotAttempt(value => value + 1)
    retrySettings()
  }
  const [usage, setUsage] = useState<CodingAgentUsage>()
  const [error, setError] = useState('')
  const [occupiedSession, setOccupiedSession] = useState<string>()
  const [pendingCommand, setPendingCommand] = useState<{ action: CodingAgentAction; sessionId: string; generation: string; previousTurnId?: string }>()
  const [disconnecting, setDisconnecting] = useState(false)
  const [reading, setReading] = useState(false)
  const [revision, setRevision] = useState(0)
  const [queueRevision, setQueueRevision] = useState(0)
  const [sessionRevision, setSessionRevision] = useState(0)
  const [directoryRevision, setDirectoryRevision] = useState(0)
  const [inspection, setInspection] = useState<SessionInspection>()
  const inspectedId = useRef<string | undefined>(undefined)
  const [inspectionResult, setInspectionResult] = useState<SessionInspection>()
  const [inspectionLoading, setInspectionLoading] = useState(false), [inspectionError, setInspectionError] = useState(''), [inspectionRevision, setInspectionRevision] = useState(0)
  const directoryRead = useRef(0)
  const historyRead = useRef(0)
  const requestedHead = useRef<string | undefined>(undefined)
  const pageRequest = useRef<AbortController | undefined>(undefined)
  const directoryPageRequest = useRef<AbortController | undefined>(undefined)
  const mounted = useRef(true)
  const scope = useMemo(() => ({ source_id: snapshot.connection.source_id, generation: snapshot.connection.generation }), [snapshot.connection.source_id, snapshot.connection.generation])
  const connected = snapshot.connection.state === 'connected'
  useEffect(() => {
    if (connected && selected) return api.watchSession?.(scope, selected)
  }, [api, connected, scope, selected])
  const key = (id: string) => `${codingAgentSourceKey(current.current.connection)}\0${current.current.connection.generation}\0${id}`
  const cache = useCallback((id: string, value: CodingAgentHistoryWindow) => {
    const map = presentation.current.histories
    map.delete(id); map.set(id, value)
    if (map.size > 6) {
      const active = key(selectedRef.current)
      for (const entry of map.keys()) if (entry !== active) { map.delete(entry); break }
    }
  }, [])
  const projectSession = useCallback((session: CodingAgentSession, started: number, settingsStarted: number) => {
    const merged = metadataUpdates.current.merge(settingsUpdates.current.merge(session, settingsStarted), started)
    return statusUpdates.current.merge(merged, started)
  }, [])
  const reconcileSession = useCallback((session: CodingAgentSession, started: number, settingsStarted: number) => {
    const merged = projectSession(session, started, settingsStarted)
    if (merged.goal) metadataUpdates.current.remember(session.id, { goal: merged.goal }, started)
    return merged
  }, [projectSession])
  const select = useCallback((id: string, summary?: CodingAgentSession) => {
    if (id === selectedRef.current) return
    selectionVersion.current++
    const cached = presentation.current.histories.get(key(id))
    if (cached) cache(key(id), cached)
    setHistory(cached); setReading(!!id && !cached)
    selectedRef.current = id; presentation.current.selected = id; setSelected(id)
    setUsage(undefined)
    setSelectedSession(summary?.id === id ? summary : undefined)
  }, [cache])
  const accept = useCallback((value: CodingAgentSnapshot, authoritative = false) => {
    const sameGeneration = sameScope(current.current.connection, value.connection)
    if (!mounted.current || (value.sequence < current.current.sequence && (!authoritative || sameGeneration))) return
    if (!sameGeneration) {
      activeResumes.current.clear()
      setResuming([])
      setOccupiedSession(undefined)
      presentation.current.histories.clear(); settingsUpdates.current.clear(); metadataUpdates.current.clear(); statusUpdates.current.clear()
      inspectedId.current = undefined; setInspection(undefined); setInspectionResult(undefined)
      setUsage(undefined); setSelectedSession(undefined); setSessions([]); setNext(undefined); setModels([])
    }
    for (const session of value.sessions) {
      metadataUpdates.current.remember(session.id, { usage: session.usage, compacting: session.compacting ?? false, goal: session.goal }, value.sequence)
      if (session.execution_settings) settingsUpdates.current.remember(session.id, session.execution_settings, ++settingsVersion.current)
      statusUpdates.current.remember(session.id, { ...session, turn_id: session.turn_id, failure: session.failure }, value.sequence)
    }
    if (value.connection.source_id) { const source = codingAgentSourceKey(value.connection); if (presentation.current.sourceId && presentation.current.sourceId !== source) select(''); presentation.current.sourceId = source }
    value = { ...value, sessions: uniqueCodingAgentSessions(value.sessions) }
    current.current = value; setSnapshot(value); setUsage(value.sessions.find((session) => session.id === selectedRef.current)?.usage); setInitialized(true)
  }, [select])
  const readSnapshot = useCallback(async (signal?: AbortSignal) => {
    const started = current.current.connection
    try {
      const value = await api.snapshot(signal)
      if (signal?.aborted || !mounted.current) return false
      const active = current.current.connection
      // 重连后序号可能重置，旧 HTTP 快照不能覆盖订阅已确认的新连接。
      if (!sameScope(started, active) && !sameScope(value.connection, active)) return false
      accept(value)
      return true
    } catch (cause) {
      if (!signal?.aborted && mounted.current && sameScope(started, current.current.connection)) throw cause
      return false
    }
  }, [api, accept])
  const refresh = useCallback(() => { for (const value of presentation.current.histories.values()) value.dirty = true; setRevision((v) => v + 1) }, [])
  const refreshQueue = useCallback(() => setQueueRevision(value => value + 1), [])
  const refreshWorkspace = useCallback(() => {
    refresh()
    refreshQueue()
  }, [refresh, refreshQueue])
  const refreshSelectedSession = useCallback(() => {
    if (selectedRef.current) setSessionRevision(value => value + 1)
  }, [])
  useEffect(() => {
    let current = true
    void settingsRequest.api.settings().then(value => {
      if (!current) return
      setSettings(previous => !previous || value.revision >= previous.revision ? value : previous)
      setSettingsRead({ request: settingsRequest })
    }).catch((cause: unknown) => {
      if (current) setSettingsRead({ request: settingsRequest, error: cause instanceof Error ? cause.message : String(cause) })
    })
    return () => { current = false }
  }, [settingsRequest])
  async function reload() {
    try { if (await readSnapshot() && mounted.current) { setError(''); refreshWorkspace(); retrySettings() } }
    catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : String(e)) }
  }
  async function disconnect() {
    if (disconnecting) return
    setDisconnecting(true); setError('')
    try {
      await api.disconnect(scope)
      accept(await api.snapshot())
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (mounted.current) setDisconnecting(false)
    }
  }
  useEffect(() => {
    mounted.current = true; presentations.set(api, presentation.current)
    const controller = new AbortController()
    const stop = api.subscribe((event) => {
      if (!mounted.current) return
      if (event.type === 'access-revoked' && event.session_id && sameScope(event, current.current.connection)) {
        const id = event.session_id
        presentation.current.histories.delete(key(id))
        presentation.current.drafts.delete(codingAgentSourceKey(current.current.connection) + ':' + id)
        if (selectedRef.current === id) select('')
        if (inspectedId.current === id) { inspectedId.current = undefined; setInspection(undefined); setInspectionResult(undefined) }
        refreshWorkspace()
        return
      }
      if ((event.type === 'snapshot' || event.type === 'connection') && event.snapshot) { accept(event.snapshot, true); refreshWorkspace(); return }
      if (event.generation !== current.current.connection.generation || codingAgentSourceKey(event) !== codingAgentSourceKey(current.current.connection) || event.sequence <= current.current.sequence) return
      current.current = { ...current.current, sequence: event.sequence }
      if (event.type === 'connection') { void readSnapshot(controller.signal).catch((e: Error) => setError(e.message)); return }
      if (event.session) {
        statusUpdates.current.remember(event.session.id, { ...event.session, turn_id: event.session.turn_id, failure: event.session.failure }, event.sequence)
        metadataUpdates.current.remember(event.session.id, { usage: event.session.usage, compacting: event.session.compacting ?? false, goal: event.session.goal }, event.sequence)
        event.session = metadataUpdates.current.merge(event.session, event.sequence)
        if (event.session.execution_settings) settingsUpdates.current.remember(event.session.id, event.session.execution_settings, ++settingsVersion.current)
        const previous = current.current.sessions.find((s) => s.id === event.session!.id)
        current.current = { ...current.current, sessions: [...current.current.sessions.filter((s) => s.id !== event.session!.id), inheritSessionSettings(event.session, previous)] }
        setSessions((items) => items.map((s) => s.id === event.session!.id ? inheritSessionSettings(event.session!, s) : s))
        setSelectedSession((session) => session?.id === event.session!.id ? inheritSessionSettings(event.session!, session) : session)
      }
      if (event.execution_settings) {
        settingsUpdates.current.remember(event.session_id!, event.execution_settings, ++settingsVersion.current)
        const update = (session: CodingAgentSession) => session.id === event.session_id
          ? { ...session, model: event.execution_settings!.model ?? session.model, execution_settings: { ...session.execution_settings, ...event.execution_settings } } : session
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }
        setSessions((items) => items.map(update)); setSelectedSession((session) => session && update(session))
      }
      if (event.goal && event.session_id) {
        metadataUpdates.current.remember(event.session_id, { goal: event.goal }, event.sequence)
        const update = (session: CodingAgentSession) => session.id === event.session_id ? { ...session, goal: event.goal } : session
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }
        setSessions((items) => items.map(update)); setSelectedSession((session) => session && update(session))
      }
      if (event.type === 'turn' || event.type === 'status') {
        const state = { ...(event.status !== undefined ? { status: event.status } : {}), ...(event.turn_id !== undefined ? { turn_id: event.turn_id } : {}), loaded: event.type === 'turn' || (!!event.status && event.status !== 'notLoaded'), ...(event.type === 'turn' ? { failure: event.failure } : {}) }
        statusUpdates.current.remember(event.session_id!, state, event.sequence)
        const update = (s: CodingAgentSession) => s.id === event.session_id ? { ...s, ...state, status: event.status ?? s.status } : s
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }
        setSessions((items) => items.map(update)); setSelectedSession((s) => s && update(s))
        if (event.type === 'turn' && event.status !== 'inProgress') {
          refresh()
          if (event.session_id === selectedRef.current) refreshQueue()
        }
      }
      if (event.type === 'compaction' || event.type === 'turn' && event.status !== 'inProgress') {
        const compacting = event.type === 'compaction' && event.status === 'inProgress'
        metadataUpdates.current.remember(event.session_id!, { compacting }, event.sequence)
        const update = (session: CodingAgentSession) => session.id === event.session_id ? { ...session, compacting } : session
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }
        setSessions((items) => items.map(update)); setSelectedSession((session) => session && update(session))
      }
      if ((event.type === 'error' && event.failure) || event.type === 'retry-recovered') {
        const failure = event.type === 'error' ? event.failure : undefined
        statusUpdates.current.remember(event.session_id!, { failure }, event.sequence)
        const update = (s: CodingAgentSession) => s.id === event.session_id ? { ...s, failure } : s
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }
        setSessions((items) => items.map(update)); setSelectedSession((s) => s && update(s))
      }
      if (event.type === 'warning' && event.message && (!event.session_id || event.session_id === selectedRef.current)) setError(event.message)
      setSnapshot(current.current)
      if (event.interaction) { current.current = { ...current.current, interactions: [...current.current.interactions.filter((i) => i.id !== event.interaction!.id), event.interaction] }; setSnapshot(current.current) }
      if (event.type === 'interaction-resolved') { current.current = { ...current.current, interactions: current.current.interactions.filter((i) => i.id !== event.interaction_id) }; setSnapshot(current.current) }
      if (event.type === 'invalidate') refreshWorkspace()
      if (event.type === 'queue' && event.session_id === selectedRef.current) refreshQueue()
      if (event.type === 'session-name') {
        setDirectoryRevision(value => value + 1)
        if (event.session_id === selectedRef.current) setSessionRevision(value => value + 1)
        if (event.session_id === inspectedId.current) setInspectionRevision(value => value + 1)
      }
      if (event.usage) {
        metadataUpdates.current.remember(event.session_id!, { usage: event.usage }, event.sequence)
        const update = (s: CodingAgentSession) => s.id === event.session_id ? { ...s, usage: event.usage } : s
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }
        setSnapshot(current.current)
        setSessions((items) => items.map(update))
        setSelectedSession((s) => s && update(s))
        if (event.session_id === selectedRef.current) setUsage(event.usage)
      }
      if (event.session_id && (event.item || event.type === 'delta' || event.type === 'turn')) {
        const id = key(event.session_id), previous = presentation.current.histories.get(id)
        // 历史窗口与实时尾部不相邻时，返回尾部会读取原生页，不能把新消息直接拼到中间。
        if (previous?.latestEvicted) return
        let items = previous?.items ?? [], evicted = previous?.evicted ?? false
        if (event.item) { const merged = mergeCodingAgentItems(items, [event.item]); items = merged.items; evicted ||= merged.evicted }
        else if (event.item_id) {
          const item = items.find((i) => i.id === event.item_id && i.turn_id === event.turn_id)
          if (item) {
            const updated = items.map((i) => i === item ? { ...i, text: (i.text + (event.delta ?? '')).slice(0, 262144), truncated: i.truncated || i.text.length + (event.delta?.length ?? 0) > 262144 } : i)
            const merged = mergeCodingAgentItems(updated, [])
            items = merged.items; evicted ||= merged.evicted
          }
        }
        const turn = event.type === 'turn' && event.turn_id && event.status ? event.turn ?? { id: event.turn_id, status: event.status } : undefined
        const turns = mergeCodingAgentTurns(items, previous?.turns, turn ? [turn] : undefined, turn?.id)
        const value: CodingAgentHistoryWindow = { ...previous, items, turns, mode: previous?.mode ?? 'items', latestEvicted: previous?.latestEvicted, next_cursor: previous?.next_cursor, truncated: previous?.truncated ?? false, evicted, revision: event.sequence, dirty: true }
        cache(id, value); if (event.session_id === selectedRef.current) setHistory(value)
      }
    }, (e) => { if (mounted.current) setError(e.message) })
    return () => { mounted.current = false; controller.abort(); pageRequest.current?.abort(); directoryPageRequest.current?.abort(); stop() }
  }, [api, accept, cache, readSnapshot, refresh, refreshQueue, refreshWorkspace, select])
  useEffect(() => {
    const controller = new AbortController()
    void readSnapshot(controller.signal).catch((cause: unknown) => {
      if (!controller.signal.aborted) setStartupError(cause instanceof Error ? cause.message : String(cause))
    })
    return () => controller.abort()
  }, [readSnapshot, snapshotAttempt])
  useEffect(() => {
    directoryPageRequest.current?.abort(); directoryPageRequest.current = undefined
    if (!connected || workspaceApi) return
    const controller = new AbortController(), generation = scope.generation, read = ++directoryRead.current, started = current.current.sequence, settingsStarted = settingsVersion.current
    void api.sessions(scope, { search, archived }, controller.signal).then((page) => {
      if (!controller.signal.aborted && read === directoryRead.current && current.current.connection.generation === generation) { setSessions(uniqueCodingAgentSessions(page.items).map((session) => reconcileSession(session, started, settingsStarted))); setNext(page.next_cursor) }
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message) })
    return () => { controller.abort(); directoryPageRequest.current?.abort() }
  }, [api, workspaceApi, connected, scope, search, archived, revision, directoryRevision, reconcileSession])
  useEffect(() => {
    if (!connected) return
    const controller = new AbortController()
    void api.models(scope, controller.signal).then((value) => { if (!controller.signal.aborted) setModels(value) }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [api, connected, scope])
  useEffect(() => {
    if (target && targetConsumed.current !== target && connected && codingAgentSourceKey(target) === codingAgentSourceKey(snapshot.connection)) { targetConsumed.current = target; presentation.current.target = target; select(target.session_id) }
  }, [target, connected, snapshot.connection, select])
  useEffect(() => {
    historyRead.current++
    pageRequest.current?.abort(); pageRequest.current = undefined
    if (!connected || !selected) { setHistory(undefined); setReading(false); return }
    const id = key(selected), cached = presentation.current.histories.get(id), controller = new AbortController()
    if (cached) setHistory(cached); else setHistory(undefined)
    const reset = requestedHead.current === id
    if (reset) requestedHead.current = undefined
    if (!reset && cached && (!cached.dirty || cached.latestEvicted)) { setReading(false); return }
    setReading(true)
    const generation = scope.generation, sequence = current.current.sequence
    void api.history(scope, selected, undefined, controller.signal).then((page) => {
      if (controller.signal.aborted || current.current.connection.generation !== generation) return
      if (selectedRef.current !== selected) return
      const value = refreshHistory(reset ? undefined : presentation.current.histories.get(id), page, sequence, current.current.sequence, cached?.items)
      cache(id, value); setHistory(value)
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message) }).finally(() => { if (!controller.signal.aborted) setReading(false) })
    return () => { controller.abort(); pageRequest.current?.abort() }
  }, [api, connected, selected, scope, revision, historyRevision, cache])
  useEffect(() => {
    setSelectedSession((session) => session?.id === selected ? session : undefined)
    if (!connected || !selected) return
    const controller = new AbortController()
    const started = current.current.sequence, settingsStarted = settingsVersion.current
    void api.session(scope, selected, controller.signal).then((value) => {
      if (controller.signal.aborted) return
      setSelectedSession(reconcileSession(value, started, settingsStarted))
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [api, connected, scope, selected, revision, sessionRevision, reconcileSession])
  const inspectionCurrent = !!inspection && sameScope(inspection.scope, scope)
  useEffect(() => {
    if (!inspection || !inspectionCurrent || !connected) { setInspectionLoading(false); return }
    const controller = new AbortController(), started = current.current.sequence, settingsStarted = settingsVersion.current
    setInspectionLoading(true); setInspectionError('')
    // 属性只补读元数据；沿用已有订阅及水位合并，绝不恢复会话或读取正文。
    void api.session(scope, inspection.session.id, controller.signal).then(session => {
      if (controller.signal.aborted || !sameScope(current.current.connection, scope)) return
      setInspectionResult({ scope, session: reconcileSession(session, started, settingsStarted), sequence: started, settingsVersion: settingsStarted })
    }).catch((e: unknown) => { if (!controller.signal.aborted) setInspectionError(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (!controller.signal.aborted) setInspectionLoading(false) })
    return () => controller.abort()
  }, [api, connected, scope, inspection, inspectionCurrent, inspectionRevision, revision, reconcileSession])
  function inspect(session: CodingAgentSession) {
    inspectedId.current = session.id
    setInspectionResult(undefined); setInspectionError('')
    setInspection({ scope, session, sequence: current.current.sequence, settingsVersion: settingsVersion.current })
  }
  function latest() {
    const cached = presentation.current.histories.get(key(selected))
    if (!cached?.latestEvicted) return
    requestedHead.current = key(selected)
    setReading(true)
    setHistoryRevision(value => value + 1)
  }
  async function loadHistoryPage(direction: 'older' | 'newer') {
    if (reading || pageRequest.current || !history || (direction === 'older' ? !history.next_cursor : !history.latestEvicted)) return
    const controller = new AbortController(), read = historyRead.current, id = key(selected)
    pageRequest.current = controller
    setReading(true)
    const sequence = current.current.sequence
    const fetchPage = (cursor?: string) => {
      controller.signal.throwIfAborted()
      return api.history(scope, selected, cursor, controller.signal)
    }
    try {
      const result = direction === 'older' ? { page: await fetchPage(history.next_cursor), cursor: history.next_cursor, newer: undefined }
        : await readNewerHistory(history, fetchPage)
      if (controller.signal.aborted || read !== historyRead.current || !mounted.current || selectedRef.current !== selected || key(selected) !== id) return
      const previous = presentation.current.histories.get(id)
      if (!previous) return
      if (!result) { latest(); return }
      const value = extendHistory(previous, result.page, result.cursor, direction, current.current.sequence, result.newer)
      if (direction === 'newer' && !value.latestEvicted && sequence < current.current.sequence) {
        value.dirty = true
        setHistoryRevision(v => v + 1)
      }
      cache(id, value); setHistory(value)
    } catch (e) {
      if (!controller.signal.aborted && mounted.current && read === historyRead.current && selectedRef.current === selected) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (pageRequest.current === controller) { pageRequest.current = undefined; if (mounted.current && read === historyRead.current) setReading(false) }
    }
  }
  async function moreSessions() {
    if (!next || directoryPageRequest.current) return
    const controller = new AbortController()
    directoryPageRequest.current = controller
    const generation = scope.generation, read = directoryRead.current, query = { search, archived, cursor: next }, started = current.current.sequence, settingsStarted = settingsVersion.current
    try { const page = await api.sessions(scope, query, controller.signal); if (controller.signal.aborted || !mounted.current || current.current.connection.generation !== generation || directoryRead.current !== read) return
      setSessions((items) => uniqueCodingAgentSessions([...items, ...page.items.map((session) => reconcileSession(session, started, settingsStarted))])); setNext(page.next_cursor)
    } catch (e) { if (!controller.signal.aborted && mounted.current && directoryRead.current === read) setError(String(e)) }
    finally { if (directoryPageRequest.current === controller) directoryPageRequest.current = undefined }
  }
  async function command(action: CodingAgentAction, body: Partial<CodingAgentCommand> & { project_id?: string } = {}, id = selected) {
    const generation = scope.generation, started = current.current.sequence, settingsStarted = settingsVersion.current, selection = selectionVersion.current
    const sourceKey = codingAgentSourceKey(snapshot.connection), sessionKey = key(id)
    const resume = action === 'resume'
    const queueAction = action.startsWith('queue-')
    if (action !== 'interrupt' && (commandBusy.current || (resume ? activeResumes.current.has(sessionKey) : activeResumes.current.size > 0))) {
      throw new Error('CODING_AGENT_BUSY')
    }
    const belongsToConnection = () => {
      const connection = current.current.connection
      return mounted.current && connection.state === 'connected' && connection.generation === generation
        && codingAgentSourceKey(connection) === sourceKey
    }
    if (resume) {
      // 继续操作按会话提交，与后端会话锁一致。切换会话不会排队补发，重复点击也不会重复提交。
      activeResumes.current.add(sessionKey)
      setResuming([...activeResumes.current])
    } else if (action !== 'interrupt') {
      commandBusy.current = true
      const session = action === 'send'
        ? selectedSession?.id === id ? selectedSession : sessions.find(session => session.id === id) ?? current.current.sessions.find(session => session.id === id)
        : undefined
      setPendingCommand({ action, sessionId: id, generation, previousTurnId: session?.turn_id })
    }
    setError('')
    try {
      const request = { ...body, source_id: scope.source_id, generation: scope.generation, operation_id: crypto.randomUUID() }
      const result = await submitCodingAgentCommand(api, action, id, request, workspaceApi && (action === 'start' || action === 'fork') ? () => workspaceApi.create(action, id, { ...request, engine_id: codingAgentEngineId(snapshot.connection) }) : undefined)
      if (!belongsToConnection()) return result
      if (action === 'resume') setOccupiedSession(value => value === sessionKey ? undefined : value)
      if (result.goal) {
        metadataUpdates.current.remember(id, { goal: result.goal }, started)
        const update = (session: CodingAgentSession) => session.id === id ? metadataUpdates.current.merge({ ...session, goal: result.goal }, started) : session
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }; setSnapshot(current.current)
        setSessions((items) => items.map(update)); setSelectedSession((session) => session && update(session))
      }
      if (result.session) {
        result.session = reconcileSession(result.session, started, settingsStarted)
        if (action === 'settings') {
          settingsUpdates.current.remember(result.session.id, { ...result.session.execution_settings, model: result.session.execution_settings?.model ?? result.session.model }, ++settingsVersion.current)
          const update = (session: CodingAgentSession) => session.id === result.session!.id ? inheritSessionSettings(result.session!, session) : session
          current.current = { ...current.current, sessions: current.current.sessions.map(update) }; setSnapshot(current.current)
          setSessions((items) => items.map(update)); setSelectedSession((session) => selectedRef.current === result.session!.id ? inheritSessionSettings(result.session!, session) : session)
        } else if (action !== 'rename') {
          if (!resume && selectionVersion.current === selection) select(result.session.id)
          if (selectedRef.current === result.session.id) setSelectedSession(result.session)
          setSessions((items) => [result.session!, ...items.filter((s) => s.id !== result.session!.id)])
        }
      }
      else if ((action === 'start' || action === 'fork') && result.operation.session_id && selectionVersion.current === selection) select(result.operation.session_id)
      if (action === 'rename') {
        const update = (session: CodingAgentSession) => session.id === id ? { ...session, title: result.session?.title ?? body.title ?? session.title } : session
        current.current = { ...current.current, sessions: current.current.sessions.map(update) }; setSnapshot(current.current)
        setSessions(items => items.map(update)); setSelectedSession(session => session && update(session))
        setInspectionResult(value => value && { ...value, session: update(value.session) })
        setInspection(value => value?.session.id === id ? { ...value, session: update(value.session) } : value)
      }
      if (action === 'delete') {
        presentation.current.drafts.delete(`${codingAgentSourceKey(snapshot.connection)}:${id}`); presentation.current.histories.delete(key(id))
        const prefix = codingAgentViewPrefix(codingAgentSourceKey(snapshot.connection), id)
        for (const viewKey of presentation.current.processViews.keys()) if (viewKey.startsWith(prefix)) presentation.current.processViews.delete(viewKey)
      }
      if ((action === 'delete' || action === 'archive') && selectedRef.current === id) select('')
      // 参数变更不影响正文和目录；缺少完整回执时只补读当前会话，沿用事件水位与取消机制。
      if (action === 'settings') { if (!result.session && selectedRef.current === id) setSessionRevision((value) => value + 1) }
      else if (action === 'rename') {
        setDirectoryRevision(value => value + 1)
        if (selectedRef.current === id) setSessionRevision(value => value + 1)
      }
      else if (resume) {
        const cached = presentation.current.histories.get(sessionKey)
        if (cached) cached.dirty = true
        if (selectedRef.current === id) {
          setHistoryRevision(value => value + 1)
          setSessionRevision(value => value + 1)
        }
      }
      else if (queueAction && action !== 'queue-start') {
        if (selectedRef.current === id) refreshQueue()
      } else {
        refresh()
        if (action === 'queue-start' && selectedRef.current === id) refreshQueue()
      }
      return result
    } catch (e) {
      if (e instanceof CodingAgentPendingOperation) {
        if (action === 'resume' && belongsToConnection()) setOccupiedSession(value => value === sessionKey ? undefined : value)
        presentation.current.operations.set(e.operation.id, e.operation)
        while (presentation.current.operations.size > 20) presentation.current.operations.delete(presentation.current.operations.keys().next().value!)
        if (mounted.current) setOperations([...presentation.current.operations.values()])
      } else if (belongsToConnection()) {
        if (action === 'resume' && e instanceof TermousApiError && e.code === 'CODING_AGENT_SESSION_IN_USE') {
          if (selectedRef.current === id) setOccupiedSession(sessionKey)
        } else {
          if (action === 'resume') setOccupiedSession(value => value === sessionKey ? undefined : value)
          const queuePanelHandlesError = queueAction && action !== 'queue-add'
          if (!queuePanelHandlesError && ((action !== 'settings' && action !== 'resume') || selectedRef.current === id)) {
            setError(e instanceof Error ? e.message : String(e))
          }
        }
      }
      throw e
    } finally {
      if (resume) {
        if (activeResumes.current.delete(sessionKey) && mounted.current) setResuming([...activeResumes.current])
      } else if (action !== 'interrupt') {
        commandBusy.current = false
        if (mounted.current) setPendingCommand(undefined)
      }
    }
  }
  async function reconcile(operation: CodingAgentOperation) {
    try {
      const value = await api.operation(operation, operation.id)
      presentation.current.operations.set(value.id, value)
      if (mounted.current) { setOperations([...presentation.current.operations.values()]); refreshWorkspace() }
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : String(e)) }
  }
  async function saveSettings(value: CodingAgentSettingsPatch) {
    if (!settings || settingsBusy.current) throw new Error('CODING_AGENT_SETTINGS_BUSY')
    settingsBusy.current = true
    try { const result = await api.saveSettings(settings.revision, value); if (mounted.current) setSettings(result) }
    catch (error) {
      // 读取最新版本，供后续更新最近目录时使用。
      try { const latest = await api.settings(); if (mounted.current) setSettings(latest) } catch { /* 保留原始写入错误供重试。 */ }
      throw error
    } finally { settingsBusy.current = false }
  }
  const inspectionValue = inspectionResult ?? inspection
  const properties = inspectionCurrent && inspectionValue ? { session: projectSession(inspectionValue.session, inspectionValue.sequence, inspectionValue.settingsVersion), loading: inspectionLoading, error: inspectionError, refresh: () => setInspectionRevision(value => value + 1), close: () => { inspectedId.current = undefined; setInspection(undefined); setInspectionResult(undefined) } } : undefined
  return { snapshot, initialized, startupError, retryStartup, accept, connected, disconnect, disconnecting, selected, selectedSession, sessionInUse: occupiedSession === key(selected), select, sessions, next, moreSessions, search, setSearch, archived, setArchived, history: connected && history === presentation.current.histories.get(key(selected)) ? history : undefined, older: () => loadHistoryPage('older'), newer: () => loadHistoryPage('newer'), latest, models, settings, launcherSettings: latestSettingsRead && latestSettingsRead.error === undefined ? settings?.value : undefined, settingsError: latestSettingsRead?.error, retrySettings, saveSettings, usage, error, setError, busy: !!pendingCommand || resuming.length > 0, pendingCommand, isResuming: (id: string) => resuming.includes(key(id)), reading, command, operations, reconcile, refresh: refreshWorkspace, refreshSelectedSession, reload, queueRevision, presentation: presentation.current, inspect, properties }
}
