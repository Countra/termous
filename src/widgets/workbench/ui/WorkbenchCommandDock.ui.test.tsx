import { act, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WorkbenchCommandDock } from './WorkbenchCommandDock'

function dock(open: boolean) {
  return (
    <WorkbenchCommandDock open={open} height={262} onHeightChange={vi.fn()}>
      <textarea aria-label="命令" />
    </WorkbenchCommandDock>
  )
}

function collapsingSlot() {
  const { rerender } = render(dock(true))
  const editor = screen.getByRole('textbox')
  const slot = document.getElementById('command-dispatch-drawer')!
  let finish!: () => void
  let cancel!: () => void
  const finished = new Promise<void>((resolve, reject) => {
    finish = resolve
    cancel = () => reject(new DOMException('高度过渡被取消', 'AbortError'))
  })
  Object.defineProperty(slot, 'getAnimations', {
    value: () => [{ transitionProperty: 'height', finished }],
  })
  rerender(dock(false))
  return { editor, finish, cancel, rerender }
}

it('收起期间保留完整内容并禁用交互，仅在容器高度动画结束后卸载', async () => {
  const { editor, finish } = collapsingSlot()
  expect(editor).toBeInTheDocument()
  expect(editor.closest('[inert]')).not.toBeNull()
  await act(async () => finish())
  expect(editor).not.toBeInTheDocument()
})

it('收起中重新展开时，旧动画回调不能销毁当前编辑器', async () => {
  const { editor, cancel, rerender } = collapsingSlot()
  rerender(dock(true))
  await act(async () => cancel())
  expect(screen.getByRole('textbox')).toBe(editor)
  expect(editor.closest('[inert]')).toBeNull()
})

it('收起期间取消动画且未重新展开时仍释放编辑器', async () => {
  const { editor, cancel } = collapsingSlot()
  await act(async () => cancel())
  expect(editor).not.toBeInTheDocument()
})

it('没有过渡时按需挂载，关闭后立即释放组件并保留折叠控制目标', () => {
  const { rerender } = render(dock(false))
  expect(screen.queryByRole('textbox')).toBeNull()
  rerender(dock(true))
  const editor = screen.getByRole('textbox')
  rerender(dock(false))
  expect(editor).not.toBeInTheDocument()
  expect(document.getElementById('command-dispatch-drawer')).toBeInTheDocument()
})
