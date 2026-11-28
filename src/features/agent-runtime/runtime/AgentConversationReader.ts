import type { AgentConversationItem, AgentConversationOptions, AgentConversationPage, AgentMessage, AgentRun } from '#entities/agent'
import type { AgentWorkspaceGateway } from '../api/agentRuntimeGateway.ts'
import { mergeTimelineMessages } from '../model/agentContentWindow.ts'
import { agentDisplaySize, agentDisplayUnits, mergeDisplayUsage, retainDisplayRuntime } from './agentConversationBudget.ts'

export interface AgentDisplayWindow {
  pages: AgentConversationPage[]
  items: AgentConversationItem[]
  loading: boolean
  error?: string
  historical: boolean
}
interface AgentProcessWindow extends AgentDisplayWindow {
  sessionId: string
  identity: string
  active: boolean
  retryDirection?: 'before' | 'after'
}
const emptyWindow = (): AgentDisplayWindow => ({ pages: [], items: [], loading: false, historical: false })
const maximumParts = 200
const maximumBytes = 16 * 1024 * 1024
const pageLimit = 50

// 只管理可重读的展示页；不合并到运行时消息，不持有任务或审批订阅。
export class AgentConversationReader {
  private windows: Record<string, AgentDisplayWindow> = {}
  private readonly processes = new Map<string, AgentProcessWindow>()
  private readonly reads = new Map<string, AbortController>()
  private readonly revisions = new Map<string, string>()
  private readonly completed = new Map<string, AgentRun>()
  private readonly listeners = new Set<() => void>()
  private version = 0
  private selected?: string
  private navigationRead?: AbortController
  private readonly gateway: Pick<AgentWorkspaceGateway, 'conversationSupported' | 'conversation' | 'messageProcess'>
  constructor(gateway: Pick<AgentWorkspaceGateway, 'conversationSupported' | 'conversation' | 'messageProcess'>) { this.gateway = gateway }
  get supported() { return this.gateway.conversationSupported === true && typeof this.gateway.conversation === 'function' && typeof this.gateway.messageProcess === 'function' }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getSnapshot = () => this.version
  window(sessionId: string) { return this.windows[sessionId] }
  process(messageId: string) { return this.processes.get(messageId) }
  select(sessionId?: string) {
    if (this.selected === sessionId) return
    this.abort()
    for (const [id, value] of this.processes) if (value.active || value.error) {
      this.processes.set(id, { ...value, active: false, error: undefined, retryDirection: undefined })
    }
    const window = sessionId ? this.windows[sessionId] : undefined
    if (sessionId && window) { delete this.windows[sessionId]; this.windows[sessionId] = window }
    this.selected = sessionId
  }
  abort() {
    for (const read of this.reads.values()) read.abort()
    this.reads.clear(); this.navigationRead = undefined
    for (const [id, value] of Object.entries(this.windows)) if (value.loading) this.windows[id] = { ...value, loading: false }
    for (const [id, value] of this.processes) if (value.loading) this.processes.set(id, { ...value, loading: false })
  }
  cancelNavigation() {
    if (!this.navigationRead) return
    const controller = this.navigationRead
    controller.abort(); this.navigationRead = undefined
    for (const [lane, read] of this.reads) if (read === controller) {
      this.reads.delete(lane)
      const session = lane.slice('conversation:'.length), window = this.windows[session]
      if (window) this.windows[session] = { ...window, loading: false }
    }
    this.emit()
  }
  remove(sessionId: string) {
    this.reads.get(`conversation:${sessionId}`)?.abort(); this.reads.delete(`conversation:${sessionId}`)
    delete this.windows[sessionId]
    this.completed.delete(sessionId)
    for (const [id, value] of this.processes) if (value.sessionId === sessionId) this.dropProcess(id)
    this.emit()
  }
  clear() { this.abort(); this.windows = {}; this.processes.clear(); this.revisions.clear(); this.completed.clear(); this.emit() }

  async load(sessionId: string, options: AgentConversationOptions = {}) {
    if (!this.supported) return
    const lane = `conversation:${sessionId}`
    const controller = this.begin(lane)
    if (options.anchorMessageId) this.navigationRead = controller
    const old = this.windows[sessionId] ?? emptyWindow()
    this.windows[sessionId] = { ...old, loading: true, error: undefined }; this.emit()
    try {
      const page = await this.readPage(limit => this.gateway.conversation!(sessionId, { ...options, signal: controller.signal, limit }), controller.signal)
      if (!this.current(lane, controller)) {
        if (options.anchorMessageId) throw new DOMException('已取消导航', 'AbortError')
        return
      }
      const latest = this.windows[sessionId] ?? old
      const pages = options.cursor ? options.direction === 'after' ? [...latest.pages, page] : [page, ...latest.pages] : [page]
      this.replaceWindow(sessionId, pages, Boolean(options.anchorMessageId || options.cursor && (options.direction !== 'after' || page.has_newer)))
      this.bound(sessionId, options.direction !== 'after' && Boolean(options.cursor || options.anchorMessageId))
    } catch (error) {
      if (this.current(lane, controller)) this.windows[sessionId] = { ...(this.windows[sessionId] ?? old), loading: false, error: readError(error) }
      if (options.anchorMessageId) throw error
    } finally {
      if (this.navigationRead === controller) this.navigationRead = undefined
      if (this.current(lane, controller)) {
        this.reads.delete(lane); this.emit()
        const run = this.completed.get(sessionId)
        if (run) void this.refresh(run)
      }
    }
  }

  async history(sessionId: string, direction: 'before' | 'after') {
    const window = this.windows[sessionId]
    if (!window || window.loading) return
    const page = direction === 'before' ? window.pages[0] : window.pages[window.pages.length - 1]
    const cursor = direction === 'before' ? page?.before_cursor : page?.after_cursor
    if (!(direction === 'before' ? page?.has_older : page?.has_newer)) {
      if (direction === 'after' && window.historical) await this.load(sessionId)
      return
    }
    if (!cursor) return
    await this.load(sessionId, { cursor, direction })
  }

  async refresh(run: AgentRun) {
    if (!this.supported || run.status !== 'completed') return
    this.completed.set(run.session_id, run)
    if (!this.windows[run.session_id] || this.windows[run.session_id]!.historical || this.windows[run.session_id]!.loading) return
    const identity = `${run.generation}:${run.revision}`
    if (this.revisions.get(run.id) === identity) return
    this.revisions.set(run.id, identity)
    if (this.revisions.size > 200) this.revisions.delete(this.revisions.keys().next().value!)
    const existing = this.windows[run.session_id]!.items.find(item => item.message.id === run.assistant_message_id)
    if (existing?.content.run_revision === run.revision && existing.content.generation === run.generation) return
    const lane = `conversation:${run.session_id}`, controller = this.begin(lane)
    try {
      const page = await this.readPage(limit => this.gateway.conversation!(run.session_id, { signal: controller.signal, limit }), controller.signal)
      if (!this.current(lane, controller)) return
      const entry = page.items.find(item => item.message.id === run.assistant_message_id)
      if (!entry || entry.content.run_id !== run.id || entry.content.generation !== run.generation || entry.content.run_revision! < run.revision) throw new Error('AGENT_CONVERSATION_STALE')
      const window = this.windows[run.session_id]
      if (!window || window.historical) return
      // 已有正文先保留；只有权威最终正文确认后才替换该消息的展示范围。
      this.replaceWindow(run.session_id, [page], false)
      this.bound(run.session_id)
    } catch (error) {
      if (this.current(lane, controller)) {
        const window = this.windows[run.session_id]
        if (window) this.windows[run.session_id] = { ...window, error: readError(error) }
      }
    } finally { if (this.current(lane, controller)) { this.reads.delete(lane); this.emit() } }
  }

  async loadProcess(sessionId: string, messageId: string, direction?: 'before' | 'after') {
    this.pruneProcesses()
    const entry = this.windows[sessionId]?.items.find(item => item.message.id === messageId)
    if (!entry || entry.content.scope !== 'final_answer') return
    const identity = processIdentity(entry)
    const old: AgentProcessWindow = this.processes.get(messageId) ?? { ...emptyWindow(), sessionId, identity, active: false }
    if (old.loading) return
    // 收起只退出展示；再次展开复用同一版本的已读页，不访问网络。
    if (!direction && old.pages.length && !old.error) {
      this.storeProcess(messageId, { ...old, active: true })
      this.bound(sessionId, false, messageId); this.emit()
      return
    }
    direction ??= old.error ? old.retryDirection : undefined
    const boundary = direction === 'before' ? old.pages[0] : old.pages[old.pages.length - 1]
    const cursor = direction === 'before' ? boundary?.before_cursor : direction === 'after' ? boundary?.after_cursor : undefined
    if (direction && !cursor) return
    const lane = `process:${messageId}`, controller = this.begin(lane)
    this.storeProcess(messageId, { ...old, active: true, loading: true, error: undefined }); this.emit()
    try {
      const page = await this.readPage(limit => this.gateway.messageProcess!(sessionId, messageId, { signal: controller.signal, cursor, direction, limit }), controller.signal)
      if (!this.current(lane, controller)) return
      const current = this.windows[sessionId]?.items.find(item => item.message.id === messageId)
      if (!current || processIdentity(current) !== identity
        || page.items.some(item => item.message.id !== messageId || item.message.session_id !== sessionId
          || item.content.scope !== 'process' || responseIdentity(item) !== responseIdentity(current)
          || item.content.version !== current.content.version || item.content.run_revision! < current.content.run_revision!)) throw new Error('AGENT_CONVERSATION_STALE')
      const pages = !direction ? [page] : direction === 'before' ? [page, ...old.pages] : [...old.pages, page]
      const process = { ...this.build(pages, false), sessionId, identity, active: true }
      this.storeProcess(messageId, process)
      this.retainRequestUsage(sessionId, process.items.map(item => item.message))
      this.bound(sessionId, direction === 'before', messageId)
    } catch (error) {
      if (this.current(lane, controller)) this.storeProcess(messageId, { ...old, active: true, loading: false, error: readError(error), retryDirection: direction })
    } finally { if (this.current(lane, controller)) { this.reads.delete(lane); this.emit() } }
  }
  releaseProcess(messageId: string) {
    this.reads.get(`process:${messageId}`)?.abort(); this.reads.delete(`process:${messageId}`)
    const process = this.processes.get(messageId)
    if (!process) return
    if (process.pages.length) this.storeProcess(messageId, { ...process, active: false, loading: false, error: undefined, retryDirection: undefined })
    else this.processes.delete(messageId)
    this.emit()
  }

  private storeProcess(messageId: string, process: AgentProcessWindow) {
    this.processes.delete(messageId); this.processes.set(messageId, process)
  }
  private dropProcess(messageId: string) {
    this.reads.get(`process:${messageId}`)?.abort(); this.reads.delete(`process:${messageId}`)
    this.processes.delete(messageId)
  }

  private replaceWindow(sessionId: string, pages: AgentConversationPage[], historical: boolean) {
    const previous = new Map(this.windows[sessionId]?.items.map(item => [item.message.id, item]))
    // 重读展示窗口不能丢掉已加载的请求明细，也不能把上一执行代次的统计带入新回复。
    const retained = pages.map(page => {
      const items = page.items.map(item => {
        const old = previous.get(item.message.id)
        if (!old?.content.run_id || old.content.run_id !== item.content.run_id || old.content.generation !== item.content.generation) return item
        const request_usage = mergeDisplayUsage(old.message.request_usage, item.message.request_usage)
        return request_usage === item.message.request_usage ? item : { ...item, message: { ...item.message, request_usage } }
      })
      return items.every((item, index) => item === page.items[index]) ? page : { ...page, items }
    })
    this.windows[sessionId] = this.build(retained, historical)
  }

  private build(pages: AgentConversationPage[], historical: boolean): AgentDisplayWindow {
    const entries = new Map<string, AgentConversationItem>()
    for (const page of pages) for (const item of page.items) {
      const previous = entries.get(item.message.id)
      if (previous && (previous.content.generation ?? 0) > (item.content.generation ?? 0)
        || previous && previous.content.generation === item.content.generation && (previous.content.run_revision ?? 0) > (item.content.run_revision ?? 0)) continue
      if (previous && previous.content.response_id === item.content.response_id && previous.content.scope === item.content.scope) {
        const merged = mergeTimelineMessages([previous.message], [item.message])[0]!
        entries.set(item.message.id, { ...item, message: { ...merged, request_usage: mergeDisplayUsage(previous.message.request_usage, item.message.request_usage) } })
      } else entries.set(item.message.id, item)
    }
    return { pages, items: [...entries.values()].sort((a, b) => a.message.sequence - b.message.sequence), loading: false, historical }
  }
  private begin(lane: string) { this.reads.get(lane)?.abort(); const controller = new AbortController(); this.reads.set(lane, controller); return controller }
  private current(lane: string, controller: AbortController) { return !controller.signal.aborted && this.reads.get(lane) === controller }
  private emit() { this.version++; for (const listener of this.listeners) listener() }
  private async readPage(read: (limit: number) => Promise<AgentConversationPage>, signal: AbortSignal) {
    let limit = pageLimit
    for (;;) {
      const page = await read(limit)
      signal.throwIfAborted()
      if (limit === 1 || agentDisplaySize(page) <= maximumBytes / 2 && agentDisplayUnits(page.items) <= maximumParts / 2) return page
      limit = Math.max(1, Math.floor(limit / 2))
    }
  }
  retainRuntime(messages: Record<string, AgentMessage[]>, runs: Record<string, AgentRun>, selected?: string) {
    const active = Object.values(runs).some(run => run.session_id === selected && ['queued', 'starting', 'running', 'waiting_approval', 'stopping'].includes(run.status))
    const processId = [...this.processes].reverse().find(([, process]) => process.active && process.sessionId === selected)?.[0]
    if (selected) this.bound(selected, false, processId, active ? 50 : 0)
    const finals = new Map<string, AgentConversationItem>()
    for (const window of Object.values(this.windows)) for (const item of window.items) {
      const run = item.content.run_id ? runs[item.content.run_id] : undefined
      if (item.content.scope === 'final_answer' && (!run || run.generation === item.content.generation && run.revision <= item.content.run_revision!)) finals.set(item.message.id, item)
    }
    // 已读取的请求明细单独保留在消息头，折叠不重新计算或清除统计。
    for (const [id, values] of Object.entries(messages)) this.retainRequestUsage(id, values)
    return retainDisplayRuntime(messages, finals, [...Object.values(this.windows), ...this.processes.values()], selected)
  }
  private retainRequestUsage(sessionId: string, messages: AgentMessage[]) {
    const window = this.windows[sessionId]
    if (!window) return
    const usage = new Map(messages.filter(message => message.request_usage?.length).map(message => [message.id, message.request_usage]))
    let changed = false
    const pages = window.pages.map(page => {
      const items = page.items.map(item => {
        const request_usage = mergeDisplayUsage(item.message.request_usage, usage.get(item.message.id))
        if (request_usage === item.message.request_usage) return item
        changed = true
        return { ...item, message: { ...item.message, request_usage } }
      })
      return items.every((item, index) => item === page.items[index]) ? page : { ...page, items }
    })
    if (changed) this.windows[sessionId] = this.build(pages, window.historical)
  }
  private bound(sessionId: string, oldest = false, processId?: string, reserve = 0) {
    this.pruneProcesses()
    // 按整页回收，保留服务端游标；展开时固定最终回答所在窗口，其余正文可以重新读取。
    const ids = Object.keys(this.windows).filter(id => id !== sessionId)
    while (ids.length > 2) delete this.windows[ids.shift()!]
    const count = () => [...Object.values(this.windows), ...this.processes.values()].reduce((sum, window) => sum + agentDisplayUnits(window.items), 0)
    const bytes = () => [...Object.values(this.windows), ...this.processes.values()].reduce((sum, window) => sum + agentDisplaySize(window.items), 0)
    const excess = () => count() > maximumParts - reserve || bytes() > maximumBytes - (reserve ? maximumBytes / 2 : 0)
    // 缓存按最近使用顺序排列，先回收已收起的过程，再压缩当前阅读窗口。
    for (const [id, process] of this.processes) if (!process.active && excess()) this.dropProcess(id)
    for (const id of ids) if (excess()) delete this.windows[id]
    this.pruneProcesses()
    for (const id of this.processes.keys()) if (id !== processId && excess()) this.dropProcess(id)
    for (const [id, window] of Object.entries(this.windows)) {
      // 只固定一页最终正文，并从两端回收，避免长回答固定所有页或在中间留下不可翻越的缺口。
      const pinned = processId ? [...window.pages].reverse().find(page => page.items.some(item => item.message.id === processId)) : undefined
      while (excess() && window.pages.length > 1) {
        let index = oldest ? window.pages.length - 1 : 0
        if (window.pages[index] === pinned) index = index === 0 ? window.pages.length - 1 : 0
        window.pages.splice(index, 1)
        Object.assign(window, this.build(window.pages, window.historical))
      }
      this.windows[id] = { ...window }
    }
    if (processId) {
      const process = this.processes.get(processId)
      while (process && excess() && process.pages.length > 1) { process.pages.splice(oldest ? process.pages.length - 1 : 0, 1); Object.assign(process, this.build(process.pages, false)) }
    }
    this.pruneProcesses()
  }

  private pruneProcesses() {
    for (const [id, process] of this.processes) {
      const entry = this.windows[process.sessionId]?.items.find(item => item.message.id === id)
      if (entry?.content.scope === 'final_answer' && processIdentity(entry) === process.identity) continue
      this.dropProcess(id)
    }
    for (const id of this.completed.keys()) if (!this.windows[id]) this.completed.delete(id)
  }
}

function readError(error: unknown) { return error instanceof Error ? error.message : 'AGENT_CONVERSATION_UNAVAILABLE' }
function responseIdentity(item: AgentConversationItem) { return `${item.content.run_id}:${item.content.generation}:${item.content.response_id}` }
function processIdentity(item: AgentConversationItem) { return `${responseIdentity(item)}:${item.content.version}:${item.content.run_revision}` }

export function conversationMessages(items: AgentConversationItem[], raw: AgentMessage[], runs: Record<string, AgentRun>) {
  const result = new Map(items.map(item => [item.message.id, item.message]))
  for (const message of raw) {
    const entry = items.find(item => item.message.id === message.id)
    const run = entry?.content.run_id ? runs[entry.content.run_id] : undefined
    const authoritative = entry?.content.scope === 'final_answer' && (!run || run.generation === entry.content.generation && run.revision <= entry.content.run_revision!)
    if (!authoritative) result.set(message.id, entry?.content.scope === 'full'
      ? mergeTimelineMessages([entry.message], [message])[0]! : message)
  }
  return [...result.values()].sort((a, b) => a.sequence - b.sequence)
}
