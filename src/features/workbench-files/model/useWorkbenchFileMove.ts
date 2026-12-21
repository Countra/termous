import { useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { fileOperationCapabilities, type FileSession, type RemoteFileEntry } from '#entities/file'
import { parentPath } from '#shared/path'
import { workbenchFileSessionKey } from './workbenchFileSessionIdentity'

const moveType = 'application/x-termous-workbench-move'

export function useWorkbenchFileMove(
  session: FileSession | undefined | null,
  directory: string,
  entries: RemoteFileEntry[],
  disabled: boolean,
  move: (session: FileSession, paths: string[], target: string) => void,
) {
  const drag = useRef<{ token: string; paths: Set<string> } | null>(null)
  const [highlight, setHighlight] = useState('')
  const sessionKey = session && workbenchFileSessionKey(session)
  const enabled = !disabled && session?.status === 'connected' && fileOperationCapabilities(session).rename

  function clear() {
    drag.current = null
    setHighlight('')
  }

  useLayoutEffect(() => {
    clear()
  }, [sessionKey, directory, enabled])

  function start(event: DragEvent, paths: string[]) {
    if (!enabled || !paths.length || paths.some(path => parentPath(path) !== directory)) {
      event.preventDefault()
      return
    }
    // 拖拽载荷只携带本面板的一次性标识，不能从外部注入远端路径。
    const token = crypto.randomUUID()
    event.dataTransfer.setData(moveType, token)
    event.dataTransfer.effectAllowed = 'move'
    drag.current = { token, paths: new Set(paths) }
  }

  function targetProps(target: string) {
    const accept = (event: DragEvent) => {
      if (!enabled || !drag.current || !event.dataTransfer.types.includes(moveType)) return false
      // 仅允许当前列表的目录和面包屑祖先，悬停时无需反复遍历全部选中项。
      if (target === directory || drag.current.paths.has(target)) return false
      return target === '/' || directory.startsWith(target + '/') || parentPath(target) === directory
    }
    return {
      'data-move-target': highlight === target || undefined,
      onDragOverCapture(event: DragEvent) {
        if (!accept(event)) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'move'
        setHighlight(target)
      },
      onDragLeaveCapture(event: DragEvent) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        setHighlight(current => current === target ? '' : current)
      },
      onDropCapture(event: DragEvent) {
        const active = drag.current
        if (!session || !active || !accept(event) || event.dataTransfer.getData(moveType) !== active.token) return
        event.preventDefault()
        event.stopPropagation()
        clear()
        const available = new Map(entries.map(entry => [entry.path, entry.kind]))
        if (parentPath(target) === directory && target !== '/' && available.get(target) !== 'directory') return
        const paths = [...active.paths]
        if (paths.every(path => available.has(path))) move(session, paths, target)
      },
    }
  }

  return { enabled, start, clear, targetProps }
}
