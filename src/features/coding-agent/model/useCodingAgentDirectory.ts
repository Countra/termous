import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import { codingAgentEngineId, codingAgentSourceKey } from '#common/coding-agent'
import type { CodingAgentWorkspaceScope } from '#common/coding-workspace'
import type { CodingAgentDirectoryEntry, CodingAgentDirectoryQuery, CodingAgentOrganization, CodingAgentOrganizationMutation, CodingAgentProject, CodingAgentProjectMutation, CodingAgentProjectPlacement, CodingAgentWorkspaceState } from '#common/coding-workspace'
import { useCodingAgentProjectSummaries } from './useCodingAgentProjectSummaries'
import { readCodingAgentDirectoryExpanded, saveCodingAgentDirectoryExpanded } from './codingAgentDirectoryPreferences'

export interface CodingAgentDirectoryWindow { items: CodingAgentDirectoryEntry[]; next?: string; loading: boolean; error: string; at: number; dirty: boolean }
interface Presentation { windows: Map<string, CodingAgentDirectoryWindow>; expanded: Set<string>; organizations: Map<string, CodingAgentOrganization>; state?: CodingAgentWorkspaceState }
const presentations = new WeakMap<CodingAgentWorkspaceGateway, Presentation>()
export function uniqueDirectoryEntries(items: CodingAgentDirectoryEntry[]) {
  const result: CodingAgentDirectoryEntry[] = [], indexes = new Map<string, number>()
  for (const entry of items) { const index = indexes.get(entry.session.id); if (index === undefined) { indexes.set(entry.session.id, result.length); result.push(entry) } else if (entry.session.updated_at >= result[index].session.updated_at) result[index] = entry }
  return result
}
function trimWindows(windows: Presentation['windows'], requests: Map<string, AbortController>, keep?: string) {
  let count = [...windows.values()].reduce((total, window) => total + window.items.length, 0)
  while (windows.size > 20 || count > 600) {
    const oldest = [...windows.keys()].find(id => id !== keep && !requests.has(id))
    if (!oldest) break
    count -= windows.get(oldest)!.items.length; windows.delete(oldest)
  }
}
function sameScope(a: CodingAgentWorkspaceScope, b: CodingAgentWorkspaceScope) { return codingAgentSourceKey(a) === codingAgentSourceKey(b) && a.generation === b.generation }
export function useCodingAgentDirectory(api: CodingAgentWorkspaceGateway | undefined, connection: CodingAgentWorkspaceScope, connected: boolean, search: string, archived: boolean, namespace?: string, deletedSessions?: ReadonlySet<string>) {
  const { engine_id, source_id, generation } = connection
  const scope = useMemo(() => ({ engine_id: codingAgentEngineId({ engine_id }), source_id, generation }), [engine_id, source_id, generation])
  const sourceKey = codingAgentSourceKey(scope)
  const [initialExpanded] = useState(() => readCodingAgentDirectoryExpanded(namespace))
  const presentation = useRef<Presentation>({ windows: new Map(), expanded: new Set(initialExpanded), organizations: new Map() })
  if (api && presentations.has(api) && !presentation.current.state) presentation.current = presentations.get(api)!
  const [state, setState] = useState<CodingAgentWorkspaceState>(presentation.current.state ?? { revision: 0, projects: [] })
  const [, setVersion] = useState(0), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const current = useRef({ scope, connected, search, archived, alive: true })
  current.current = { scope, connected, search, archived, alive: true }
  const requests = useRef(new Map<string, AbortController>()), mutating = useRef(false)
  const stateRequest = useRef<AbortController | undefined>(undefined)
  const invalidations = useRef(0), mutationIds = useRef(new Map<string, string>())
  const summary = useCodingAgentProjectSummaries(api, scope, archived, invalidations.current)
  const scopeKey = `${sourceKey}\0${scope.generation}\0${connected}\0${search}\0${archived}`
  const key = useCallback((group: string) => `${scopeKey}\0${group}`, [scopeKey])
  const notify = useCallback(() => { if (current.current.alive) setVersion(value => value + 1) }, [])
  const remember = useCallback((source: CodingAgentWorkspaceScope, entry: CodingAgentDirectoryEntry, revision: number) => {
    const id = `${codingAgentSourceKey(source)}\0${entry.session.id}`, previous = presentation.current.organizations.get(id)
    if (previous && previous.revision > (entry.organization?.revision ?? revision)) return
    const organization: CodingAgentOrganization = entry.organization ?? { engine_id: codingAgentEngineId(source), source_id: source.source_id, session_id: entry.session.id, revision, summary: entry.session }
    presentation.current.organizations.delete(id); presentation.current.organizations.set(id, organization)
    while (presentation.current.organizations.size > 600) presentation.current.organizations.delete(presentation.current.organizations.keys().next().value!)
  }, [])
  const accept = useCallback((value: CodingAgentWorkspaceState) => {
    if (!current.current.alive || value.revision < (presentation.current.state?.revision ?? 0)) return
    const projects = new Set(value.projects.map(project => `project:${project.id}`))
    const expandedCount = presentation.current.expanded.size
    let removed = false
    for (const group of presentation.current.expanded) if (group.startsWith('project:') && !projects.has(group)) { presentation.current.expanded.delete(group); removed = true }
    if (presentation.current.expanded.size !== expandedCount) saveCodingAgentDirectoryExpanded(presentation.current.expanded, namespace)
    for (const [id] of presentation.current.windows) {
      const group = id.slice(id.lastIndexOf('\0') + 1)
      if (!group.startsWith('project:') || projects.has(group)) continue
      requests.current.get(id)?.abort(); requests.current.delete(id); presentation.current.windows.delete(id); removed = true
    }
    if (removed) { invalidations.current++; for (const window of presentation.current.windows.values()) window.dirty = true }
    presentation.current.state = value; setState(value)
  }, [namespace])
  const readState = useCallback((signal: AbortSignal) => {
    if (!api || signal.aborted) return
    void api.state(signal).then(value => { if (!signal.aborted) accept(value) }).catch(e => { if (!signal.aborted && current.current.alive) setError(e instanceof Error ? e.message : String(e)) })
  }, [api, accept])
  const load = useCallback(async (group: string, more = false, force = false, silent = false): Promise<void> => {
    if (!api || !scope.source_id || !current.current.connected || !current.current.alive || !sameScope(current.current.scope, scope)) return
    const id = key(group), previous = presentation.current.windows.get(id)
    if (requests.current.has(id) || more && !previous?.next) return
    if (!force && !more && previous && !previous.dirty && Date.now() - previous.at < 30_000) return
    const controller = new AbortController(), started = invalidations.current; requests.current.set(id, controller)
    presentation.current.windows.set(id, { items: previous?.items ?? [], next: previous?.next, at: previous?.at ?? 0, dirty: true, loading: !silent, error: '' }); notify()
    trimWindows(presentation.current.windows, requests.current, id)
    const query: CodingAgentDirectoryQuery = { view: group.startsWith('project:') ? 'project' : group as CodingAgentDirectoryQuery['view'], project_id: group.startsWith('project:') ? group.slice(8) : undefined, search, archived, cursor: more ? previous?.next : undefined }
    try {
      const count = !more && force ? previous?.items.length ?? 0 : 0
      let page = await api.directory(scope, count > 30 ? { ...query, limit: Math.min(count, 100) } : query, controller.signal)
      const pages = [page]
      let refreshed = uniqueDirectoryEntries(page.items)
      // 刷新名称时补读已展开的范围，避免用户翻过的旧页突然消失。
      for (let reads = 1; reads < 4 && !controller.signal.aborted && page.next_cursor && refreshed.length < count; reads++) {
        const cursor = page.next_cursor
        const next = await api.directory(scope, { ...query, cursor, limit: Math.min(count - refreshed.length, 100) }, controller.signal)
        refreshed = uniqueDirectoryEntries([...refreshed, ...next.items])
        pages.push(next)
        page = next
        if (page.next_cursor === cursor) break
      }
      if (controller.signal.aborted || !current.current.alive) return
      for (const result of pages) {
        for (const entry of result.items) remember(scope, entry, result.revision)
      }
      const items = uniqueDirectoryEntries([...(more ? previous?.items ?? [] : []), ...refreshed])
      // 每个目录窗口最多驻留 200 条摘要；继续翻页时释放最早的显示页，正文缓存独立管理。
      presentation.current.windows.delete(id); presentation.current.windows.set(id, { items: items.slice(-200), next: page.next_cursor, loading: false, error: '', at: Date.now(), dirty: started !== invalidations.current })
      // 目录请求结束后仍可能补读状态，取消范围必须跟随订阅而非已释放的分页请求。
      if (page.revision > (presentation.current.state?.revision ?? 0) && stateRequest.current) readState(stateRequest.current.signal)
    } catch (e) {
      if (!controller.signal.aborted && current.current.alive) presentation.current.windows.set(id, { items: previous?.items ?? [], next: previous?.next, at: previous?.at ?? 0, dirty: true, loading: false, error: silent ? previous?.error ?? '' : e instanceof Error ? e.message : String(e) })
    } finally {
      if (requests.current.get(id) === controller) requests.current.delete(id)
      trimWindows(presentation.current.windows, requests.current, id)
      notify()
      if (!controller.signal.aborted && current.current.alive && started !== invalidations.current && (search ? group === 'search' : presentation.current.expanded.has(group))) void load(group, false, true, silent)
    }
  }, [api, scope, key, search, archived, notify, readState, remember])
  // 恢复偏好不代表项目仍存在；权威列表就绪后才读取对应目录。
  const visibleGroups = useCallback(() => search ? ['search'] : [...presentation.current.expanded].filter(group => !group.startsWith('project:')
    || presentation.current.state?.projects.some(project => group === `project:${project.id}`)), [search])
  const refreshVisible = useCallback(() => {
    for (const group of visibleGroups()) {
      if (presentation.current.windows.get(key(group))?.items.length) void load(group, false, true, true)
    }
  }, [visibleGroups, key, load])
  const invalidate = useCallback(() => {
    invalidations.current++
    notify()
    for (const [id, value] of presentation.current.windows) if (id.startsWith(`${sourceKey}\0`)) value.dirty = true
    if (!sameScope(current.current.scope, scope)) return
    for (const group of visibleGroups()) void load(group, false, true)
  }, [scope, sourceKey, visibleGroups, load, notify])
  useEffect(() => {
    if (deletedSessions?.size) invalidate()
  }, [deletedSessions, invalidate])
  useEffect(() => {
    current.current.alive = true
    if (!api) return
    presentations.set(api, presentation.current)
    const controller = new AbortController()
    stateRequest.current = controller; readState(controller.signal)
    const stop = api.subscribe(event => {
      if (!current.current.alive) return
      if (event.type === 'snapshot' || event.type === 'organization' || event.type === 'project-placement') readState(controller.signal)
      if (event.type === 'project-placement') return
      if (!event.source_id || event.source_id === scope.source_id && codingAgentEngineId(event) === codingAgentEngineId(scope)) invalidate()
    }, e => { if (current.current.alive) setError(e.message) })
    return () => { controller.abort(); if (stateRequest.current === controller) stateRequest.current = undefined; stop() }
  }, [api, scope, readState, invalidate])
  useEffect(() => {
    for (const group of visibleGroups()) void load(group)
    const active = requests.current
    return () => { for (const [id, controller] of active) { controller.abort(); const value = presentation.current.windows.get(id); if (value) { value.loading = false; value.dirty = true } }; active.clear(); trimWindows(presentation.current.windows, active) }
  }, [load, visibleGroups])
  useEffect(() => { for (const group of visibleGroups()) void load(group) }, [state.revision, load, visibleGroups])
  useEffect(() => () => { current.current.alive = false }, [])
  function toggle(group: string) {
    if (group !== 'pinned' && group !== 'other' && !presentation.current.state?.projects.some(project => group === `project:${project.id}`)) return
    if (presentation.current.expanded.has(group)) { presentation.current.expanded.delete(group); requests.current.get(key(group))?.abort(); requests.current.delete(key(group)); const value = presentation.current.windows.get(key(group)); if (value) value.loading = false }
    else { presentation.current.expanded.add(group); void load(group) }
    saveCodingAgentDirectoryExpanded(presentation.current.expanded, namespace)
    notify()
  }
  async function mutate<T>(identity: string, write: (revision: number, operation: string) => Promise<T>, apply?: (result: T) => void, refreshDirectory = true): Promise<T> {
    if (!api || mutating.current) throw new Error('CODING_WORKSPACE_BUSY')
    mutating.current = true; setBusy(true); setError('')
    const canReport = () => current.current.alive && sameScope(current.current.scope, scope)
    let operation = mutationIds.current.get(identity)
    if (!operation) { operation = crypto.randomUUID(); mutationIds.current.set(identity, operation); while (mutationIds.current.size > 32) mutationIds.current.delete(mutationIds.current.keys().next().value!) }
    try {
      const result = await write(presentation.current.state?.revision ?? 0, operation); mutationIds.current.delete(identity)
      // 项目回执已包含权威列表，直接应用；只有组织回执需要补读全局项目状态。
      if (apply) apply(result)
      else { try { accept(await api.state()) } catch (e) { if (canReport()) setError(e instanceof Error ? e.message : String(e)) } }
      if (refreshDirectory) invalidate()
      return result
    }
    catch (e) { if (canReport()) setError(e instanceof Error ? e.message : String(e)); try { accept(await api.state()) } catch { /* 保留原始写入错误和未保存编辑。 */ }; throw e }
    finally { mutating.current = false; if (current.current.alive) setBusy(false) }
  }
  function organize(id: string, value: Pick<CodingAgentOrganizationMutation, 'project_id' | 'pinned'>) {
    return mutate(JSON.stringify(['organize', sourceKey, id, value]), async (revision, operation) => {
      const organization = await api!.organize(scope, id, { ...value, operation_id: operation, expected_revision: revision })
      remember(scope, { session: organization.summary, organization, availability: 'available' }, organization.revision)
      for (const [key, window] of presentation.current.windows) if (key.startsWith(`${sourceKey}\0`)) window.items = window.items.map(entry => entry.session.id === id ? { ...entry, organization } : entry)
      notify(); return organization
    })
  }
  function saveProject(project: CodingAgentProject | undefined, value: Pick<CodingAgentProjectMutation, 'name' | 'directories'>) { return mutate(JSON.stringify(['save-project', project?.id, value]), (revision, operation) => api!.saveProject(project?.id ?? '', { ...value, operation_id: operation, expected_revision: revision }), accept) }
  function deleteProject(project: CodingAgentProject) { return mutate(JSON.stringify(['delete-project', project.id]), (revision, operation) => api!.deleteProject(project.id, { name: '', directories: [], operation_id: operation, expected_revision: revision }), accept) }
  function placeProject(project: CodingAgentProject, value: Pick<CodingAgentProjectPlacement, 'pinned' | 'before_project_id'>) { return mutate(JSON.stringify(['place-project', project.id, value]), (revision, operation) => api!.placeProject(project.id, { ...value, operation_id: operation, expected_revision: revision }), accept, false) }
  const known = new Map<string, CodingAgentDirectoryEntry>()
  const projects = new Set(state.projects.map(project => project.id))
  for (const [key, window] of presentation.current.windows) if (key.startsWith(`${sourceKey}\0`)) for (const entry of window.items) {
    if (deletedSessions?.has(entry.session.id)) continue
    let organization = presentation.current.organizations.get(`${sourceKey}\0${entry.session.id}`) ?? entry.organization
    // 权威项目列表已移除的归属不能被旧分页恢复，原生会话和置顶仍然保留。
    if (organization?.project_id && organization.revision <= state.revision && !projects.has(organization.project_id)) organization = { ...organization, project_id: undefined, revision: state.revision }
    const previous = known.get(entry.session.id)
    const value = { ...entry, organization }
    if (!previous || (value.organization?.revision ?? 0) >= (previous.organization?.revision ?? 0)) known.set(entry.session.id, value)
  }
  function window(group: string) {
    const value = presentation.current.windows.get(key(group)); if (!value) return value
    return { ...value, items: value.items.map(entry => ({ ...entry, organization: known.get(entry.session.id)?.organization ?? entry.organization })).filter(entry => {
      const organization: CodingAgentOrganization | undefined = entry.organization
      if (organization?.deleted || deletedSessions?.has(entry.session.id)) return false
      if (group === 'search' || group === 'local') return true
      if (group === 'pinned') return !!organization?.pinned_at
      if (group === 'other') return !organization?.pinned_at && !organization?.project_id
      return !organization?.pinned_at && organization?.project_id === group.slice(8)
    }) }
  }
  return { state, error, setError, busy, window, expanded: presentation.current.expanded, toggle, load, refresh: invalidate, refreshVisible, organize, saveProject, deleteProject, placeProject, summary, find: (id: string) => known.get(id) }
}
export type CodingAgentDirectoryState = ReturnType<typeof useCodingAgentDirectory>
