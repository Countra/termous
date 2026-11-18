import { useCallback, useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import type { CodingAgentProject } from '#common/coding-workspace'
import type { CodingAgentDirectoryState } from './useCodingAgentDirectory'

const projectDragType = 'application/x-termous-coding-agent-project'
interface Destination { id: string; edge: 'before' | 'after'; before: string }

export function useCodingAgentProjectDrag(directory: CodingAgentDirectoryState, scope: string, disabled: boolean) {
  const current = useRef({ directory, scope, disabled }); current.current = { directory, scope, disabled }
  const active = useRef<{ id: string; token: string; scope: string } | undefined>(undefined)
  const [dragging, setDragging] = useState<string>(), [target, setTarget] = useState<Destination>()
  const end = useCallback(() => { active.current = undefined; setDragging(undefined); setTarget(undefined) }, [])
  useEffect(() => {
    window.addEventListener('dragend', end); window.addEventListener('drop', end)
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') end() }
    window.addEventListener('keydown', escape)
    return () => { active.current = undefined; window.removeEventListener('dragend', end); window.removeEventListener('drop', end); window.removeEventListener('keydown', escape) }
  }, [end])
  useEffect(() => { end() }, [scope, end])
  function activeProject(event: DragEvent<HTMLElement>) {
    const value = current.current, drag = active.current
    if (!drag || drag.scope !== value.scope || value.disabled || value.directory.busy || !event.dataTransfer.types.includes(projectDragType) || event.dataTransfer.types.includes('Files')) return
    return value.directory.state.projects.find(p => p.id === drag.id)
  }
  function destination(event: DragEvent<HTMLElement>, project: CodingAgentProject): Destination | undefined {
    const projects = current.current.directory.state.projects, moving = activeProject(event), receiving = projects.find(p => p.id === project.id)
    if (!moving || !receiving || moving.id === receiving.id || !!moving.pinned_at !== !!receiving.pinned_at) return
    const bounds = event.currentTarget.getBoundingClientRect(), edge = event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before'
    const lane = projects.filter(p => !!p.pinned_at === !!moving.pinned_at && p.id !== moving.id)
    const at = lane.findIndex(p => p.id === receiving.id)
    const before = lane[at + (edge === 'after' ? 1 : 0)]?.id ?? ''
    const next = projects.filter(p => !!p.pinned_at === !!moving.pinned_at)
    if ((next[next.findIndex(p => p.id === moving.id) + 1]?.id ?? '') === before) return
    return { id: receiving.id, edge, before }
  }
  function start(event: DragEvent<HTMLElement>, project: CodingAgentProject) {
    if (current.current.disabled || current.current.directory.busy) { event.preventDefault(); return }
    const token = crypto.randomUUID()
    event.dataTransfer.setData(projectDragType, token); event.dataTransfer.effectAllowed = 'move'
    active.current = { id: project.id, token, scope: current.current.scope }; setDragging(project.id)
  }
  function over(event: DragEvent<HTMLElement>, project: CodingAgentProject) {
    const moving = activeProject(event)
    if (!moving) return
    const value = destination(event, project)
    event.dataTransfer.dropEffect = value ? 'move' : 'none'; setTarget(value)
    event.stopPropagation()
    const receiving = current.current.directory.state.projects.find(p => p.id === project.id)
    // 同一区域的原位置允许取消落下；跨置顶区域仍拒绝，不能借排序改变置顶状态。
    if (receiving && !!moving.pinned_at === !!receiving.pinned_at) { event.preventDefault(); event.dataTransfer.dropEffect = 'move' }
  }
  function leave(event: DragEvent<HTMLElement>) {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setTarget(undefined)
  }
  function overSurface(event: DragEvent<HTMLElement>) {
    if (event.defaultPrevented || !activeProject(event)) return
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; setTarget(undefined)
  }
  function dropSurface(event: DragEvent<HTMLElement>) {
    if (!activeProject(event)) return
    event.preventDefault(); event.stopPropagation(); end()
  }
  async function drop(event: DragEvent<HTMLElement>, project: CodingAgentProject) {
    const drag = active.current, moving = activeProject(event)
    if (!drag || !moving) return
    event.preventDefault(); event.stopPropagation()
    const value = destination(event, project)
    const valid = event.dataTransfer.getData(projectDragType) === drag.token
    end()
    if (!value || !valid) return
    try { await current.current.directory.placeProject(moving, { before_project_id: value.before }) }
    catch { /* 业务层展示错误并保留权威顺序，拖拽不自动重放写入。 */ }
  }
  return { dragging, target, start, over, leave, drop, end, overSurface, dropSurface }
}
