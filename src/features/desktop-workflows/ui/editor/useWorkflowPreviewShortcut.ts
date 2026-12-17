import { useEffect, useEffectEvent, useId, type RefObject } from 'react'
import { applyShortcutDispatchResult, useOptionalShortcutRuntime } from '#entities/shortcuts'

export const workflowPreviewRefreshAction = 'workflow.preview.refresh'
const dialogOrMenu = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'
const modalDialogs = '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'

export function useWorkflowPreviewShortcut(scope: RefObject<HTMLDivElement | null> | undefined, refresh: () => boolean) {
  const shortcuts = useOptionalShortcutRuntime()
  const runtime = shortcuts?.runtime
  const contextId = `workflow-preview:${useId()}`
  const refreshCurrent = useEffectEvent(refresh)

  useEffect(() => {
    if (!runtime || !scope) return
    const disposeContext = runtime.pushContext({ id: contextId, layer: 'page', scopes: ['workflow.preview'] })
    const disposeHandler = runtime.registerHandler(contextId, workflowPreviewRefreshAction, () => refreshCurrent() ? 'handled' : 'blocked')
    const listeners = new AbortController()
    window.addEventListener('keydown', event => {
      const root = scope.current
      const target = event.target
      if (!root || root.closest('[hidden], [inert]') || !(target instanceof Element)) return
      // 焦点可能停在进入工作流时的外层区域。弹窗和其他工作台拥有各自的按键。
      if (!root.contains(target) && !target.contains(root)) return
      if (target.closest(`${dialogOrMenu}, [aria-haspopup][aria-expanded="true"], [inert], [hidden], [data-termous-shortcut-exclusive="true"]`)) return
      if (target.contains(root) && [...document.querySelectorAll(modalDialogs)].some(dialog => dialog.getClientRects().length > 0)) return
      const result = runtime.dispatch(event, {
        adapterId: contextId,
        contextIds: [contextId],
        editable: !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'),
      })
      applyShortcutDispatchResult(event, result, true)
    }, { capture: true, signal: listeners.signal })
    window.addEventListener('keyup', event => runtime.releaseKey(event.code), { capture: true, signal: listeners.signal })
    window.addEventListener('blur', () => runtime.releaseAllKeys(), { signal: listeners.signal })
    return () => {
      listeners.abort()
      disposeHandler()
      disposeContext()
    }
  }, [contextId, runtime, scope])

  return shortcuts?.labels.get(workflowPreviewRefreshAction)
}
