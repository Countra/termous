import { useEffectEvent, useId, useLayoutEffect, type KeyboardEvent } from 'react'
import { applyShortcutDispatchResult, useShortcutRuntime } from '#entities/shortcuts'

const dialogSelector = '[role="dialog"], [role="alertdialog"]'

export function useNoteSaveShortcut(active: boolean, save: (focused?: HTMLElement) => void) {
  const { runtime } = useShortcutRuntime()
  const contextId = `notes-editor:${useId()}`
  const saveFocusedNote = useEffectEvent(() => {
    const focused = document.activeElement
    save(focused instanceof HTMLElement ? focused : undefined)
  })

  useLayoutEffect(() => {
    if (!active) return
    const disposeContext = runtime.pushContext({
      id: contextId,
      layer: 'focus',
      scopes: ['notes.editor'],
      isActive: () => noteShortcutArea(document.activeElement)?.dataset.noteSaveShortcut === contextId,
    })
    const disposeHandler = runtime.registerHandler(contextId, 'notes.editor.save', () => {
      saveFocusedNote()
      return 'handled'
    })
    return () => {
      disposeHandler()
      disposeContext()
    }
  }, [active, contextId, runtime])

  if (!active) return
  return {
    'data-shortcut-adapter': 'notes-editor',
    'data-note-save-shortcut': contextId,
    onKeyDownCapture(event: KeyboardEvent<HTMLElement>) {
      if (noteShortcutArea(event.target) !== event.currentTarget) return
      const result = runtime.dispatch(event.nativeEvent, {
        adapterId: contextId,
        contextIds: [contextId],
        editable: true,
      })
      applyShortcutDispatchResult(event, result, true)
    },
  }
}

export type NoteSaveShortcutProps = ReturnType<typeof useNoteSaveShortcut>

function noteShortcutArea(target: EventTarget | null) {
  if (!(target instanceof Element) || target.closest('[hidden], [inert]')) return
  const area = target.closest<HTMLElement>('[data-note-save-shortcut]')
  // 详情抽屉显式接入保存作用域，其他表单弹窗独立处理按键。
  if (area && area.closest(dialogSelector) === target.closest(dialogSelector)) return area
}
