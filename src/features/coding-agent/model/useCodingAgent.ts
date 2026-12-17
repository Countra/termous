import { codingAgentViewPrefix } from './timeline'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { CodingAgentSessionMetadata } from './sessionMetadata'
import { CodingAgentSessionState } from './sessionState'
import { SubagentEvents } from './subagentEvents'
import { CodingAgentDraftStore } from './draftStore'
import { CodingAgentTurnInterrupts } from './turnInterrupts'
import { CodingAgentSettingsUpdates, inheritSessionSettings, sessionExecutionSettings } from './executionSettings'
import { TermousApiError } from '#shared/api'
import { CodingAgentOperationStore, CodingAgentPendingOperation, matchesCodingAgentOperation, submitCodingAgentCommand } from './operation'
import { isCodingAgentReadCanceled, isCodingAgentSessionMissing, isReasoningConflict } from './feedback'
import { useWorkspaceFeedback } from './useWorkspaceFeedback'
import type { CodingAgentGateway, CodingAgentHistoryWindow, CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import { applyHistoryEvent, cachedHistoryPage, latestHistory, prependHistory, uniqueCodingAgentSessions, refreshHistory, TranscriptCache, transcriptKey } from '#entities/coding-agent'
import { codingAgentEngineId, codingAgentSourceKey } from '#common/coding-agent'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentModel, CodingAgentOperation, CodingAgentScope, CodingAgentSession, CodingAgentSettings, CodingAgentSnapshot, CodingAgentUsage, CodingAgentSettingsPatch } from '#common/coding-agent'

interface Presentation {
  target?: { engine_id?: string; source_id: string; session_id: string }
  sourceId: string
  selected: string
  histories: TranscriptCache
  drafts: CodingAgentDraftStore
  interrupts: CodingAgentTurnInterrupts
  operations: CodingAgentOperationStore
  processViews: Map<string, boolean>
}
interface SessionInspection { scope: CodingAgentScope; session: CodingAgentSession; sequence: number; settingsVersion: number }
const presentations = new WeakMap<CodingAgentGateway, Presentation>()
const empty: CodingAgentSnapshot = { connection: { source_id: '', generation: '', state: 'disconnected', capabilities: {} }, sequence: 0, sessions: [], interactions: [], closing: false }

function sameScope(a: CodingAgentScope, b: CodingAgentScope) {
  return a.generation === b.generation && codingAgentSourceKey(a) === codingAgentSourceKey(b)
}

export function useCodingAgent(api: CodingAgentGateway, target?: { engine_id?: string; source_id: string; session_id: string }, workspaceApi?: CodingAgentWorkspaceGateway, preferencesVersion = 0, operationStore?: CodingAgentOperationStore) {
  const presentation = useRef<Presentation>(presentations.get(api) ?? {
    sourceId: '', selected: '', histories: new TranscriptCache(), drafts: new CodingAgentDraftStore(),
    interrupts: new CodingAgentTurnInterrupts(), operations: operationStore ?? new CodingAgentOperationStore(), processViews: new Map(),
  })
  const receipts = presentation.current.operations
  const operations = useSyncExternalStore(receipts.subscribe, receipts.list)
  const [snapshot, setSnapshot] = useState(empty)
  const [initialized, setInitialized] = useState(false)
  const [startupError, setStartupError] = useState<string>()
  const [snapshotAttempt, setSnapshotAttempt] = useState(0)
  const current = useRef(snapshot)
  const deletedSessions = useRef(new Set<string>())
  const [subagentEvents] = useState(() => new SubagentEvents(presentation.current.histories))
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
  const [modelsRevision, setModelsRevision] = useState(0)
  const { feedback, report, clear, clearSession, reset } = useWorkspaceFeedback()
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
  const pageRequest = useRef<AbortController | undefined>(undefined)
  const directoryPageRequest = useRef<AbortController | undefined>(undefined)
  const mounted = useRef(true)
  const scope = useMemo(() => ({ source_id: snapshot.connection.source_id, generation: snapshot.connection.generation }), [snapshot.connection.source_id, snapshot.connection.generation])
  const connected = snapshot.connection.state === 'connected'
  useEffect(() => {
    if (connected && selected) return api.watchSession?.(scope, selected)
  }, [api, connected, scope, selected])
  const key = (id: string) => transcriptKey(current.current.connection, id)
  const selectedKey = transcriptKey(snapshot.connection, selected)
  useEffect(() => {
    if (connected && selected) return presentation.current.histories.retain(selectedKey)
  }, [connected, selected, selectedKey])
  const cache = useCallback((id: string, value: CodingAgentHistoryWindow) => {
    presentation.current.histories.set(id, value)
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
    if (deletedSessions.current.has(id)) return
    if (id === selectedRef.current) return
    selectionVersion.current++
    clearSession()
    setError('')
    const cached = presentation.current.histories.get(key(id))
    if (cached) cache(key(id), cached)
    setHistory(cached); setReading(!!id && !cached)
    selectedRef.current = id; presentation.current.selected = id; setSelected(id)
    setUsage(undefined); setModels([])
    setSelectedSession(summary?.id === id ? summary : undefined)
  }, [cache, clearSession])
  const accept = useCallback((value: CodingAgentSnapshot, authoritative = false) => {
    const sameGeneration = sameScope(current.current.connection, value.connection)
    if (!mounted.current || (value.sequence < current.current.sequence && (!authoritative || sameGeneration))) return
    if (authoritative || !sameGeneration) subagentEvents.resync(value.connection, current.current.connection, value.sequence)
    if (!sameGeneration) {
      deletedSessions.current = new Set()
      reset()
      setError('')
      activeResumes.current.clear()
      setResuming([])
      setOccupiedSession(undefined)
      presentation.current.histories.clear(); settingsUpdates.current.clear(); metadataUpdates.current.clear(); statusUpdates.current.clear()
      inspectedId.current = undefined; setInspection(undefined); setInspectionResult(undefined)
      setUsage(undefined); setSelectedSession(undefined); setSessions([]); setNext(undefined); setModels([])
    }
    for (const session of value.sessions) {
      metadataUpdates.current.remember(session.id, { usage: session.usage, compacting: session.compacting ?? false, goal: session.goal }, value.sequence)
      const observed = sessionExecutionSettings(session)
      if (observed) settingsUpdates.current.remember(session.id, observed, ++settingsVersion.current)
      statusUpdates.current.remember(session.id, { ...session, turn_id: session.turn_id, failure: session.failure }, value.sequence)
    }
    if (value.connection.source_id) { const source = codingAgentSourceKey(value.connection); if (presentation.current.sourceId && presentation.current.sourceId !== source) select(''); presentation.current.sourceId = source }
    value = { ...value, sessions: uniqueCodingAgentSessions(value.sessions).filter(session => !deletedSessions.current.has(session.id)),
      interactions: value.interactions.filter(interaction => !deletedSessions.current.has(interaction.session_id)) }
    current.current = value; setSnapshot(value); setUsage(value.sessions.find((session) => session.id === selectedRef.current)?.usage); setInitialized(true)
  }, [select, subagentEvents, reset])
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
  const refresh = useCallback((session?: string) => {
    const histories = presentation.current.histories
    if (session) {
      const value = histories.get(key(session))
      if (value) value.dirty = true
    } else for (const value of histories.values()) value.dirty = true
    if (!session || session === selectedRef.current) setHistoryRevision(v => v + 1)
    setRevision(v => v + 1)
  }, [])
  const refreshQueue = useCallback(() => setQueueRevision(value => value + 1), [])
  const refreshWorkspace = useCallback(() => {
    refresh()
    refreshQueue()
  }, [refresh, refreshQueue])
  const refreshSelectedSession = useCallback(() => {
    if (selectedRef.current) setSessionRevision(value => value + 1)
  }, [])
  const removeDeletedSession = useCallback((id: string, child = false) => {
    if (deletedSessions.current.has(id)) return
    const deleted = new Set(deletedSessions.current)
    deleted.add(id)
    if (deleted.size > 1024) deleted.delete(deleted.values().next().value!)
    deletedSessions.current = deleted
    const { connection, sequence } = current.current
    const source = codingAgentSourceKey(connection)
    presentation.current.drafts.delete(`${source}:${id}`)
    const prefix = codingAgentViewPrefix(source, id)
    for (const viewKey of presentation.current.processViews.keys()) {
      if (viewKey.startsWith(prefix)) presentation.current.processViews.delete(viewKey)
    }
    subagentEvents.removeSession({ ...connection, sequence, type: 'invalidate', reason: 'deleted', session_id: id, child })
    if (child) {
      setSnapshot(current.current)
      return
    }
    current.current = { ...current.current, sessions: current.current.sessions.filter(session => session.id !== id),
      interactions: current.current.interactions.filter(interaction => interaction.session_id !== id) }
    setSnapshot(current.current)
    setSessions(items => items.filter(session => session.id !== id))
    setOccupiedSession(occupied => occupied === transcriptKey(connection, id) ? undefined : occupied)
    if (selectedRef.current === id) select('')
    if (inspectedId.current === id) {
      inspectedId.current = undefined
      setInspection(undefined)
      setInspectionResult(undefined)
    }
    // 已发起的目录请求可能携带删除前的快照，从新水位刷新。
    directoryRead.current++
    directoryPageRequest.current?.abort()
    setDirectoryRevision(revision => revision + 1)
  }, [select, subagentEvents])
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
  async function retryConnection() {
    try {
      if (await readSnapshot()) clear('connection')
    } catch (error) {
      if (mounted.current) report('connection', error, 'snapshot')
    }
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
      if (controller.signal.aborted) return
      if (event.type === 'access-revoked' && event.session_id && sameScope(event, current.current.connection)) {
        const id = event.session_id
        subagentEvents.revoke(event)
        presentation.current.drafts.delete(codingAgentSourceKey(current.current.connection) + ':' + id)
        if (selectedRef.current === id) select('')
        if (inspectedId.current === id) { inspectedId.current = undefined; setInspection(undefined); setInspectionResult(undefined) }
        refreshWorkspace()
        return
      }
      if ((event.type === 'snapshot' || event.type === 'connection') && event.snapshot) {
        accept(event.snapshot, true)
        clear('connection')
        refreshWorkspace()
        return
      }
      if (event.generation !== current.current.connection.generation || codingAgentSourceKey(event) !== codingAgentSourceKey(current.current.connection) || event.sequence <= current.current.sequence) return
      current.current = { ...current.current, sequence: event.sequence }
      if (event.session_id && event.type === 'invalidate' && event.reason === 'deleted') {
        removeDeletedSession(event.session_id, event.child)
        return
      }
      if (event.session_id && deletedSessions.current.has(event.session_id)) return
      subagentEvents.receive(event)
      if (event.child) return
      if (event.type === 'connection') {
        void readSnapshot(controller.signal).then(accepted => {
          if (accepted) clear('connection')
        }).catch((error: unknown) => {
          if (!controller.signal.aborted) report('connection', error, 'snapshot')
        })
        return
      }
      if (event.session) {
        statusUpdates.current.remember(event.session.id, { ...event.session, turn_id: event.session.turn_id, failure: event.session.failure }, event.sequence)
        metadataUpdates.current.remember(event.session.id, { usage: event.session.usage, compacting: event.session.compacting ?? false, goal: event.session.goal }, event.sequence)
        event.session = metadataUpdates.current.merge(event.session, event.sequence)
        const observed = sessionExecutionSettings(event.session)
        if (observed) settingsUpdates.current.remember(event.session.id, observed, ++settingsVersion.current)
        const previous = current.current.sessions.find((s) => s.id === event.session!.id)
        current.current = { ...current.current, sessions: [...current.current.sessions.filter((s) => s.id !== event.session!.id), inheritSessionSettings(event.session, previous)] }
        setSessions((items) => items.map((s) => s.id === event.session!.id ? inheritSessionSettings(event.session!, s) : s))
        setSelectedSession((session) => session?.id === event.session!.id ? inheritSessionSettings(event.session!, session) : session)
      }
      if (event.execution_settings) {
        settingsUpdates.current.remember(event.session_id!, event.execution_settings, ++settingsVersion.current)
        const update = (session: CodingAgentSession) => session.id === event.session_id
          ? inheritSessionSettings({ ...session, model: event.execution_settings!.model ?? session.model, execution_settings: event.execution_settings }, session) : session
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
          refresh(event.session_id)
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
      if (event.type === 'invalidate') { refresh(event.session_id); refreshQueue() }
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
        const value = applyHistoryEvent(previous ?? { mode: 'items', items: [], truncated: false, evicted: false, revision: 0, dirty: true }, event)
        cache(id, value); if (event.session_id === selectedRef.current) setHistory(value)
      }
    }, error => { if (!controller.signal.aborted) report('connection', error, 'events') })
    return () => { mounted.current = false; controller.abort(); pageRequest.current?.abort(); directoryPageRequest.current?.abort(); stop() }
  }, [api, accept, cache, readSnapshot, refresh, refreshQueue, refreshWorkspace, select, subagentEvents, report, clear, removeDeletedSession])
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
    clear('more_sessions')
    const currentRead = () => !controller.signal.aborted && read === directoryRead.current && current.current.connection.generation === generation
    void api.sessions(scope, { search, archived }, controller.signal).then((page) => {
      if (!currentRead()) return
      setSessions(uniqueCodingAgentSessions(page.items).filter(session => !deletedSessions.current.has(session.id))
        .map((session) => reconcileSession(session, started, settingsStarted)))
      setNext(page.next_cursor)
      clear('sessions')
    }).catch((e: unknown) => {
      if (currentRead() && !isCodingAgentReadCanceled(e)) report('sessions', e)
    })
    return () => { controller.abort(); directoryPageRequest.current?.abort() }
  }, [api, workspaceApi, connected, scope, search, archived, revision, directoryRevision, reconcileSession, report, clear])
  useEffect(() => {
    if (!connected || !selected) return
    const controller = new AbortController()
    const currentRead = () => !controller.signal.aborted && selected === selectedRef.current && sameScope(scope, current.current.connection) && current.current.connection.state === 'connected'
    void api.models(scope, controller.signal, selected).then((value) => {
      if (!currentRead()) return
      setModels(value)
      clear('models')
    }).catch((e: unknown) => {
      if (currentRead() && !isCodingAgentReadCanceled(e)) report('models', e)
    })
    return () => controller.abort()
  }, [api, connected, scope, selected, modelsRevision, report, clear])
  useEffect(() => {
    if (target && targetConsumed.current !== target && connected && codingAgentSourceKey(target) === codingAgentSourceKey(snapshot.connection)) { targetConsumed.current = target; presentation.current.target = target; select(target.session_id) }
  }, [target, connected, snapshot.connection, select])
  useEffect(() => {
    historyRead.current++
    pageRequest.current?.abort(); pageRequest.current = undefined
    if (!connected || !selected) { setHistory(undefined); setReading(false); return }
    const id = key(selected), cached = presentation.current.histories.get(id), controller = new AbortController()
    if (cached) setHistory(cached); else setHistory(undefined)
    if (cached && (!cached.dirty || cached.latestEvicted)) { setReading(false); return }
    setReading(true)
    const generation = scope.generation, sequence = current.current.sequence
    const currentRead = () => !controller.signal.aborted && current.current.connection.generation === generation && selectedRef.current === selected
    void api.history(scope, selected, undefined, controller.signal).then((page) => {
      if (!currentRead()) return
      const value = refreshHistory(presentation.current.histories.get(id), page, sequence, current.current.sequence, cached?.items)
      cache(id, value); setHistory(value)
      clear('history')
      clear('older_history')
    }).catch((e: unknown) => {
      if (currentRead() && !isCodingAgentReadCanceled(e)) report('history', e)
    }).finally(() => { if (currentRead()) setReading(false) })
    return () => { controller.abort(); pageRequest.current?.abort() }
  }, [api, connected, selected, scope, historyRevision, cache, report, clear])
  useEffect(() => {
    setSelectedSession((session) => session?.id === selected ? session : undefined)
    if (!connected || !selected) return
    const controller = new AbortController()
    const started = current.current.sequence, settingsStarted = settingsVersion.current
    const currentRead = () => !controller.signal.aborted && sameScope(scope, current.current.connection) && selectedRef.current === selected
    void api.session(scope, selected, controller.signal).then((value) => {
      if (!currentRead()) return
      setSelectedSession(reconcileSession(value, started, settingsStarted))
      clear('session')
    }).catch((e: unknown) => {
      if (!currentRead() || isCodingAgentReadCanceled(e)) return
      if (isCodingAgentSessionMissing(e)) removeDeletedSession(selected)
      else report('session', e)
    })
    return () => controller.abort()
  }, [api, connected, scope, selected, revision, sessionRevision, reconcileSession, report, clear, removeDeletedSession])
  const inspectionCurrent = !!inspection && sameScope(inspection.scope, scope)
  useEffect(() => {
    if (!inspection || !inspectionCurrent || !connected) { setInspectionLoading(false); return }
    const controller = new AbortController(), started = current.current.sequence, settingsStarted = settingsVersion.current
    setInspectionLoading(true); setInspectionError('')
    // 属性只补读元数据；沿用已有订阅及水位合并，绝不恢复会话或读取正文。
    void api.session(scope, inspection.session.id, controller.signal).then(session => {
      if (controller.signal.aborted || inspectedId.current !== inspection.session.id || !sameScope(current.current.connection, scope)) return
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
    pageRequest.current?.abort()
    pageRequest.current = undefined
    setReading(false)
    const value = latestHistory(cached)
    cache(key(selected), value); setHistory(value)
    if (value.dirty) setHistoryRevision(v => v + 1)
  }
  function retryHistory() {
    const cached = presentation.current.histories.get(key(selected))
    if (cached) cached.dirty = true
    setHistoryRevision(value => value + 1)
  }
  async function loadHistoryPage(direction: 'older' | 'newer') {
    if (reading || pageRequest.current || !history) return
    const local = cachedHistoryPage(history, direction)
    if (local) {
      cache(key(selected), local); setHistory(local)
      if (!local.latestEvicted && local.dirty) setHistoryRevision(v => v + 1)
      return
    }
    if (direction === 'newer' || !history.next_cursor) return
    const controller = new AbortController(), read = historyRead.current, id = key(selected)
    pageRequest.current = controller
    setReading(true)
    try {
      const page = await api.history(scope, selected, history.next_cursor, controller.signal)
      if (controller.signal.aborted || read !== historyRead.current || !mounted.current || selectedRef.current !== selected || key(selected) !== id) return
      const previous = presentation.current.histories.get(id)
      if (!previous) return
      const value = prependHistory(previous, page)
      cache(id, value); setHistory(value)
      clear('older_history')
    } catch (e) {
      if (!controller.signal.aborted && mounted.current && read === historyRead.current && selectedRef.current === selected &&
        sameScope(scope, current.current.connection) && !isCodingAgentReadCanceled(e)) report('older_history', e)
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
      setSessions((items) => uniqueCodingAgentSessions([...items, ...page.items.filter(session => !deletedSessions.current.has(session.id))
        .map((session) => reconcileSession(session, started, settingsStarted))])); setNext(page.next_cursor)
      clear('more_sessions')
    } catch (e) {
      if (!controller.signal.aborted && mounted.current && directoryRead.current === read &&
        sameScope(scope, current.current.connection) && !isCodingAgentReadCanceled(e)) report('more_sessions', e, 'sessions')
    }
    finally { if (directoryPageRequest.current === controller) directoryPageRequest.current = undefined }
  }
  async function command(action: CodingAgentAction, body: Partial<CodingAgentCommand> & { project_id?: string } = {}, targetId = selected) {
    // 新建会话没有父会话，远控端会拒绝携带已有会话 ID 的创建请求。
    const id = action === 'start' ? '' : targetId
    const generation = scope.generation, started = current.current.sequence, settingsStarted = settingsVersion.current, selection = selectionVersion.current
    const sourceKey = codingAgentSourceKey(snapshot.connection), sessionKey = key(id)
    const resume = action === 'resume'
    const interrupt = action === 'interrupt'
    const queueAction = action.startsWith('queue-')
    if (action === 'delete' && receipts.list().some(operation => operation.action === 'delete' &&
      operation.session_id === id && operation.source_id === scope.source_id && (operation.state === 'uncertain' || operation.state === 'submitted'))) {
      throw new Error('CODING_AGENT_UNCERTAIN')
    }
    if (!interrupt && (commandBusy.current || (resume ? activeResumes.current.has(sessionKey) : activeResumes.current.size > 0))) {
      throw new Error('CODING_AGENT_BUSY')
    }
    const interrupts = presentation.current.interrupts
    const turnId = body.turn_id
    if (action === 'steer' && turnId && interrupts.has(snapshot.connection, id, turnId)) throw new Error('CODING_AGENT_BUSY')
    // 中断可与普通提交并发，但同一轮次的请求在切换会话或切页后仍需去重。
    const finishInterrupt = interrupt && turnId ? interrupts.begin(snapshot.connection, id, turnId) : undefined
    if (interrupt && turnId && !finishInterrupt) throw new Error('CODING_AGENT_BUSY')
    const belongsToConnection = () => {
      const connection = current.current.connection
      return mounted.current && connection.state === 'connected' && connection.generation === generation
        && codingAgentSourceKey(connection) === sourceKey
    }
    if (resume) {
      // 继续操作按会话提交，与后端会话锁一致。切换会话不会排队补发，重复点击也不会重复提交。
      activeResumes.current.add(sessionKey)
      setResuming([...activeResumes.current])
    } else if (!interrupt) {
      commandBusy.current = true
      const session = action === 'send'
        ? selectedSession?.id === id ? selectedSession : sessions.find(session => session.id === id) ?? current.current.sessions.find(session => session.id === id)
        : undefined
      setPendingCommand({ action, sessionId: id, generation, previousTurnId: session?.turn_id })
    }
    const area = action === 'start' ? 'create'
      : ['send', 'steer', 'queue-add', 'compact', 'interrupt'].includes(action) ? 'composer'
      : !id || id !== selectedRef.current ? 'workspace_action' : 'session_action'
    clear(area, action)
    try {
      const request = { ...body, source_id: scope.source_id, generation: scope.generation, operation_id: crypto.randomUUID() }
      const result = await submitCodingAgentCommand(api, action, id, request, workspaceApi && (action === 'start' || action === 'fork') ? () => workspaceApi.create(action, id, { ...request, engine_id: codingAgentEngineId(snapshot.connection) }) : undefined)
      if (action === 'delete') {
        if (belongsToConnection()) removeDeletedSession(id)
        receipts.remember(result.operation)
        return result
      }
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
          const observed = sessionExecutionSettings(result.session)
          if (observed) settingsUpdates.current.remember(result.session.id, observed, ++settingsVersion.current)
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
      if (action === 'archive' && selectedRef.current === id) select('')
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
        refresh(result.operation.session_id || id)
        if (action === 'queue-start' && selectedRef.current === id) refreshQueue()
      }
      return result
    } catch (e) {
      if (e instanceof CodingAgentPendingOperation) {
        if (action === 'resume' && belongsToConnection()) setOccupiedSession(value => value === sessionKey ? undefined : value)
        receipts.remember(e.operation)
      } else if (belongsToConnection()) {
        if (action === 'resume' && e instanceof TermousApiError && e.code === 'CODING_AGENT_SESSION_IN_USE') {
          if (selectedRef.current === id) setOccupiedSession(sessionKey)
        } else {
          if (action === 'resume') setOccupiedSession(value => value === sessionKey ? undefined : value)
          if (selectedRef.current === id && isReasoningConflict(e)) {
            setSessionRevision(value => value + 1)
            setModelsRevision(value => value + 1)
          } else if (selectedRef.current === id && e instanceof TermousApiError && (e.code === 'coding_invalid_params' || e.details?.reason === 'invalid_params') &&
            (body.options?.model || body.options?.effort)) setModelsRevision(value => value + 1)
          if (action === 'delete' && isCodingAgentSessionMissing(e)) removeDeletedSession(id)
          const ownsFeedback = !['settings', 'rename', 'goal-set', 'goal-clear', 'delete'].includes(action) && (!queueAction || action === 'queue-add')
          if (ownsFeedback && (action === 'start' || selectionVersion.current === selection)) {
            report(area, e, action)
          }
        }
      }
      throw e
    } finally {
      finishInterrupt?.()
      if (resume) {
        if (activeResumes.current.delete(sessionKey) && mounted.current) setResuming([...activeResumes.current])
      } else if (!interrupt) {
        commandBusy.current = false
        if (mounted.current) setPendingCommand(undefined)
      }
    }
  }
  async function verifyDeleteTarget(operation: CodingAgentOperation) {
    const connection = current.current.connection
    if (operation.action !== 'delete' || !operation.session_id || connection.state !== 'connected' ||
      connection.source_id !== operation.source_id || deletedSessions.current.has(operation.session_id)) return
    try {
      await api.session(connection, operation.session_id)
    } catch (error) {
      // 只读检查只确认目标是否存在，级联结果仍由原操作回执确认。
      if (mounted.current && sameScope(connection, current.current.connection) && isCodingAgentSessionMissing(error)) {
        removeDeletedSession(operation.session_id)
      }
    }
  }
  async function reconcile(operation: CodingAgentOperation) {
    const connection = current.current.connection
    const lookupScope = connection.source_id === operation.source_id && connection.generation ? connection : operation
    let value: CodingAgentOperation
    try {
      value = await api.operation(lookupScope, operation.id)
    } catch (error) {
      await verifyDeleteTarget(operation)
      throw error
    }
    if (!matchesCodingAgentOperation(value, operation)) {
      throw new Error('CODING_AGENT_CONTRACT_INVALID')
    }
    if (receipts.get(operation.id) !== operation) return
    receipts.remember(value)
    presentation.current.drafts.reconcile(value)
    if (!mounted.current) return value
    if (value.action === 'delete') {
      if (value.state === 'completed' && value.session_id && value.source_id === current.current.connection.source_id) {
        removeDeletedSession(value.session_id)
      } else if (value.state === 'uncertain' || value.state === 'submitted') {
        await verifyDeleteTarget(value)
      }
      return value
    }
    if (value.state === 'completed' && sameScope(value, current.current.connection) && (!operation.session_id || operation.session_id === selectedRef.current)) {
      refreshWorkspace()
    }
    return value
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
  return {
    snapshot, initialized, startupError, retryStartup, accept, connected, disconnect, disconnecting,
    selected, selectedSession, sessionInUse: occupiedSession === key(selected), select, sessions, next, moreSessions, search, setSearch, archived, setArchived,
    history: connected && history === presentation.current.histories.get(key(selected)) ? history : undefined,
    older: () => loadHistoryPage('older'), newer: () => loadHistoryPage('newer'), latest, retryHistory,
    models, retryModels: () => setModelsRevision(value => value + 1),
    retrySessions: () => setDirectoryRevision(value => value + 1),
    settings, launcherSettings: latestSettingsRead && latestSettingsRead.error === undefined ? settings?.value : undefined,
    settingsError: latestSettingsRead?.error, retrySettings, saveSettings, usage, error, setError, feedback, report, clear,
    busy: !!pendingCommand || resuming.length > 0, pendingCommand, isResuming: (id: string) => resuming.includes(key(id)), reading, command, operations, reconcile,
    refresh: refreshWorkspace, refreshSelectedSession, retryConnection, queueRevision, presentation: presentation.current, inspect, properties, subagentEvents,
    deletedSessions: deletedSessions.current,
  }
}
