import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { NoteGroup } from '#entities/note'
import type { MoveNoteGroup } from './useNoteGroupOrder'

const transferType = 'application/x-termous-note-group'
type DropEdge = 'before' | 'after'
type Source = { id: string; order: string; token: string }
type Destination = { id: string; edge: DropEdge }
type Drag = Source & { target?: Destination }

export function useNoteGroupDrag(groups: NoteGroup[], disabled: boolean, move: MoveNoteGroup) {
  const enabled = !disabled && groups.length > 1
  const {order, positions} = useMemo(() => {
    const ids = groups.map(group => group.id)
    return {order: JSON.stringify(ids), positions: new Map(ids.map((id, index) => [id, index]))}
  }, [groups])
  const source = useRef<Source>(undefined)
  const keyboardGrip = useRef<HTMLButtonElement>(null)
  const [drag, setDrag] = useState<Drag>()
  const active = enabled && drag?.order === order ? drag : undefined
  const dragging = active !== undefined

  const reset = useCallback(() => {
    source.current = undefined
    setDrag(undefined)
  }, [])

  // 列表更新后先结束旧拖动，避免延迟清理取消用户刚从新列表发起的拖动。
  useLayoutEffect(reset, [enabled, order, reset])
  useEffect(() => {
    if (!dragging) return
    function cancel(event: KeyboardEvent) {
      if (event.key === 'Escape') reset()
    }
    window.addEventListener('dragend', reset)
    window.addEventListener('drop', reset)
    window.addEventListener('keydown', cancel)
    return () => {
      window.removeEventListener('dragend', reset)
      window.removeEventListener('drop', reset)
      window.removeEventListener('keydown', cancel)
    }
  }, [dragging, reset])
  useLayoutEffect(() => {
    // 列表节点换位后恢复焦点，连续按方向键时仍能移动同一分组。
    keyboardGrip.current?.focus()
    keyboardGrip.current = null
  }, [order])

  function dragSource(event: DragEvent<HTMLElement>) {
    const current = source.current
    return enabled && current?.order === order && event.dataTransfer.types.includes(transferType)
      ? current : undefined
  }

  function destination(event: DragEvent<HTMLElement>, from: string, id: string): Destination | undefined {
    const fromIndex = positions.get(from)
    const targetIndex = positions.get(id)
    if (from === id || fromIndex === undefined || targetIndex === undefined) return
    const {top, height} = event.currentTarget.getBoundingClientRect()
    const edge = event.clientY < top + height / 2 ? 'before' : 'after'
    // 只有落下后确实会换位时，才标记插入位置。
    const insertion = targetIndex + Number(edge === 'after') - Number(fromIndex < targetIndex)
    if (insertion !== fromIndex) return {id, edge}
  }

  function gripProps(id: string) {
    return {
      draggable: enabled,
      'aria-keyshortcuts': 'ArrowUp ArrowDown',
      onDragStart(event: DragEvent<HTMLButtonElement>) {
        if (!enabled) {
          event.preventDefault()
          return
        }
        const current = {id, order, token: crypto.randomUUID()}
        source.current = current
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(transferType, current.token)
        const row = event.currentTarget.closest<HTMLElement>('[data-note-group-row]')
        if (row) {
          const bounds = row.getBoundingClientRect()
          event.dataTransfer.setDragImage(row, event.clientX - bounds.left, event.clientY - bounds.top)
        }
        setDrag(current)
      },
      onDragEnd: reset,
      onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
        if (!enabled || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
        event.preventDefault()
        const after = event.key === 'ArrowDown'
        const index = positions.get(id)
        const anchor = index === undefined ? undefined : groups[index + (after ? 1 : -1)]
        if (anchor) {
          keyboardGrip.current = event.currentTarget
          move(id, anchor.id, after)
        }
      },
    }
  }

  function rowProps(id: string) {
    return {
      'data-note-group-row': true,
      'data-group-dragging': active?.id === id || undefined,
      'data-group-drop': active?.target?.id === id ? active.target.edge : undefined,
      onDragOver(event: DragEvent<HTMLElement>) {
        const from = dragSource(event)
        if (!from) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        const target = destination(event, from.id, id)
        setDrag(current => {
          if (!current || (current.target?.id === target?.id && current.target?.edge === target?.edge)) return current
          return {...current, target}
        })
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        setDrag(current => current?.target?.id === id ? {...current, target: undefined} : current)
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const from = dragSource(event)
        if (!from || event.dataTransfer.getData(transferType) !== from.token) return
        event.preventDefault()
        const target = destination(event, from.id, id)
        reset()
        if (target) move(from.id, target.id, target.edge === 'after')
      },
    }
  }

  return { enabled, gripProps, rowProps }
}
