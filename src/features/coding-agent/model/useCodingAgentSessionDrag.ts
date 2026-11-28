import { useCallback, useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import type { CodingAgentDirectoryEntry } from '#common/coding-workspace'
import type { CodingAgentDirectoryState } from './useCodingAgentDirectory'

const sessionDragType = 'application/x-termous-coding-agent-session'
interface DraggedSession { id: string; project: string; token: string; scope: string }
interface PendingMove { group: string; scope: string }

// 拖拽只携带当前侧栏生成的临时身份；归组仍由原业务接口确认，不接受外部拖入的会话参数。
export function useCodingAgentSessionDrag({ source, connected, query, archived, directory, moved }: {
  source: string; connected: boolean; query: string; archived: boolean; directory: CodingAgentDirectoryState
  moved: (name: string) => void
}) {
  const scope = JSON.stringify([source, connected, query, archived])
  const current = useRef({ source, scope, query, directory, moved })
  current.current = { source, scope, query, directory, moved }
  const alive = useRef(true), active = useRef<DraggedSession | undefined>(undefined), pending = useRef<PendingMove | undefined>(undefined)
  const hover = useRef<{ group: string; timer?: ReturnType<typeof setTimeout> } | undefined>(undefined)
  const [dragging, setDragging] = useState<string>(), [target, setTarget] = useState<string>(), [moving, setMoving] = useState<string>()
  const clearHover = useCallback(() => { clearTimeout(hover.current?.timer); hover.current = undefined }, [])
  const end = useCallback(() => {
    active.current = undefined; clearHover()
    if (alive.current) { setDragging(undefined); setTarget(undefined) }
  }, [clearHover])
  useEffect(() => {
    alive.current = true
    window.addEventListener('dragend', end); window.addEventListener('drop', end)
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') end() }
    window.addEventListener('keydown', escape)
    return () => {
      alive.current = false; clearHover(); active.current = undefined
      window.removeEventListener('dragend', end); window.removeEventListener('drop', end); window.removeEventListener('keydown', escape)
    }
  }, [end, clearHover])
  useEffect(() => { end(); pending.current = undefined; setMoving(undefined) }, [scope, end])

  function owned(event: DragEvent<HTMLElement>) {
    return !!active.current && Array.from(event.dataTransfer.types).includes(sessionDragType) && !Array.from(event.dataTransfer.types).includes('Files')
  }
  function destination(group: string): string | undefined {
    const value = current.current, session = active.current
    if (!session || session.scope !== value.scope || !value.source || value.directory.busy || pending.current) return
    let project: string
    if (group === 'other') project = ''
    else if (group.startsWith('project:') && value.directory.state.projects.some(item => item.id === group.slice(8))) project = group.slice(8)
    else return
    const latest = value.directory.find(session.id)?.organization
    const currentProject = latest ? latest.project_id ?? '' : session.project
    if (latest?.deleted || currentProject === project) return
    return project
  }
  function start(event: DragEvent<HTMLElement>, entry: CodingAgentDirectoryEntry) {
    if (!current.current.source || current.current.directory.busy || pending.current) { event.preventDefault(); return }
    const token = crypto.randomUUID()
    event.dataTransfer.setData(sessionDragType, token)
    event.dataTransfer.effectAllowed = 'move'
    active.current = { id: entry.session.id, project: entry.organization?.project_id ?? '', token, scope: current.current.scope }
    setDragging(entry.session.id)
  }
  function over(event: DragEvent<HTMLElement>, group: string) {
    if (!owned(event)) return
    const project = destination(group)
    if (project === undefined) { event.dataTransfer.dropEffect = 'none'; clearHover(); setTarget(undefined); return }
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; setTarget(group)
    if (hover.current?.group === group) return
    clearHover(); hover.current = { group }
    if (!current.current.query && !current.current.directory.expanded.has(group)) {
      hover.current.timer = setTimeout(() => {
        if (active.current && hover.current?.group === group && destination(group) !== undefined && !current.current.directory.expanded.has(group)) current.current.directory.toggle(group)
      }, 600)
    }
  }
  function leave(event: DragEvent<HTMLElement>, group: string) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    if (hover.current?.group === group) { clearHover(); setTarget(undefined) }
  }
  function overSurface(event: DragEvent<HTMLElement>) {
    const value = current.current, session = active.current
    if (event.defaultPrevented || !owned(event) || !session || session.scope !== value.scope || !value.source || value.directory.busy || pending.current || value.directory.find(session.id)?.organization?.deleted) return
    // 原位置和列表空白允许取消落下，避免浏览器把正在进行的内部拖拽显示为禁止。
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'
    clearHover(); setTarget(undefined)
  }
  function dropSurface(event: DragEvent<HTMLElement>) {
    if (!owned(event)) return
    event.preventDefault(); event.stopPropagation(); end()
  }
  async function drop(event: DragEvent<HTMLElement>, group: string) {
    if (!owned(event)) return
    event.preventDefault(); event.stopPropagation()
    const session = active.current, project = destination(group)
    const valid = session && event.dataTransfer.getData(sessionDragType) === session.token
    end()
    if (!session || !valid || project === undefined) return
    const value = current.current, operation = { group, scope: value.scope }
    pending.current = operation; setMoving(group)
    try {
      await value.directory.organize(session.id, { project_id: project })
      if (!alive.current || current.current.scope !== operation.scope) return
      if (!value.query && !current.current.directory.expanded.has(group)) current.current.directory.toggle(group)
      value.moved(project ? current.current.directory.state.projects.find(item => item.id === project)?.name ?? project : '')
    } catch { /* 原业务层保留错误和已知位置，拖拽不预先移除会话或自动重试写入。 */ }
    finally { if (pending.current === operation) { pending.current = undefined; if (alive.current) setMoving(undefined) } }
  }
  return { dragging, target, moving, start, end, over, leave, drop, overSurface, dropSurface }
}
