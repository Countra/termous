import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import type { NoteSummary } from '#entities/note'

export type NoteDropTarget = {kind: 'group'; id: string} | {kind: 'note'; id: string; after: boolean}

const transferType = 'application/x-termous-note-sidebar'

export function useNoteSidebarDrag(viewKey: string, onMove: (source: NoteSummary, target: NoteDropTarget) => void) {
  const source = useRef<{note: NoteSummary; viewKey: string; token: string} | null>(null)
  const [drag, setDrag] = useState<{id: string; viewKey: string; target?: NoteDropTarget}>()
  const active = drag?.viewKey === viewKey ? drag : undefined

  const reset = useCallback(() => {
    source.current = null
    setDrag(undefined)
  }, [])

  useEffect(reset, [reset, viewKey])

  function start(event: DragEvent, note: NoteSummary, preview: HTMLElement | null) {
    const token = crypto.randomUUID()
    event.dataTransfer.setData(transferType, token)
    event.dataTransfer.effectAllowed = 'move'
    if (preview) {
      const bounds = preview.getBoundingClientRect()
      event.dataTransfer.setDragImage(preview, event.clientX - bounds.left, event.clientY - bounds.top)
    }
    source.current = {note, viewKey, token}
    setDrag({id: note.id, viewKey})
  }

  function accepts(event: DragEvent) {
    return source.current?.viewKey === viewKey && event.dataTransfer.types.includes(transferType)
  }

  function hover(event: DragEvent, target: NoteDropTarget) {
    if (!accepts(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDrag(current => {
      const previous = current?.target
      if (!current || (previous?.kind === target.kind && previous.id === target.id &&
        (previous.kind === 'group' || (target.kind === 'note' && previous.after === target.after)))) return current
      return {...current, target}
    })
  }

  function leave(event: DragEvent, target: Pick<NoteDropTarget, 'kind' | 'id'>) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    setDrag(current => current?.target?.kind === target.kind && current.target.id === target.id
      ? {...current, target: undefined} : current)
  }

  function overSurface(event: DragEvent) {
    if (event.defaultPrevented || !accepts(event)) return
    // 原位置和空白可用来结束拖动，经过这些位置时继续使用移动指针。
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDrag(current => current?.target ? {...current, target: undefined} : current)
  }

  function dropSurface(event: DragEvent) {
    if (event.defaultPrevented || !accepts(event) || event.dataTransfer.getData(transferType) !== source.current?.token) return
    event.preventDefault()
    reset()
  }

  function drop(event: DragEvent, target: NoteDropTarget) {
    const current = source.current
    if (!current || !accepts(event) || event.dataTransfer.getData(transferType) !== current.token) return
    event.preventDefault()
    reset()
    onMove(current.note, target)
  }

  return {active, start, hover, leave, drop, overSurface, dropSurface, reset}
}
