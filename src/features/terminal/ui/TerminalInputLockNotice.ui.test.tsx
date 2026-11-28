import { App as AntdApp } from 'antd'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, expect, it, vi } from 'vitest'
import { i18n } from '#shared/i18n'
import type { TerminalInputLock } from '../model/terminalProtocol'
import { TerminalInputLockNotice } from './TerminalInputLockNotice.tsx'

beforeEach(async () => { await i18n.changeLanguage('zh-CN') })

function setup() {
  const onTakeBack = vi.fn(() => true)
  const onRestoreFocus = vi.fn()
  const tree = (lock: TerminalInputLock) => (
    <I18nextProvider i18n={i18n}>
      <AntdApp>
        <TerminalInputLockNotice lock={lock} onTakeBack={onTakeBack} onRestoreFocus={onRestoreFocus} />
        <button type="button">其他面板</button>
      </AntdApp>
    </I18nextProvider>
  )
  const view = render(tree({ locked: true, owner: 'remote_control' }))
  return { onTakeBack, onRestoreFocus, updateLock: (lock: TerminalInputLock) => view.rerender(tree(lock)) }
}

it('发送收回后保留按钮焦点，直到输入锁解除才恢复终端焦点', async () => {
  const user = userEvent.setup()
  const { onTakeBack, onRestoreFocus, updateLock } = setup()
  await user.tab()
  const takeBack = screen.getByRole('button', { name: '收回控制权' })
  expect(takeBack).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(onTakeBack).toHaveBeenCalledOnce()
  expect(takeBack).toHaveFocus()
  expect(onRestoreFocus).not.toHaveBeenCalled()
  updateLock({ locked: false })
  expect(takeBack).not.toBeInTheDocument()
  expect(onRestoreFocus).toHaveBeenCalledOnce()
})

it('等待解锁时切换面板，解锁事件不抢回焦点', async () => {
  const user = userEvent.setup()
  const { onRestoreFocus, updateLock } = setup()
  await user.tab()
  await user.keyboard('{Enter}')
  await user.tab()
  const other = screen.getByRole('button', { name: '其他面板' })
  expect(other).toHaveFocus()
  updateLock({ locked: false })
  expect(onRestoreFocus).not.toHaveBeenCalled()
  expect(other).toHaveFocus()
})
