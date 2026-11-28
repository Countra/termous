import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { I18nextProvider } from 'react-i18next'
import { expect, test, vi } from 'vitest'
import type { AppExitBridge, AppExitPromptMessage } from '#common/contracts'
import { i18n } from '#shared/i18n'
import { AppExitDialog } from './AppExitDialog'

const fixture = vi.hoisted(() => ({ bridge: undefined as AppExitBridge | undefined }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ appExit: fixture.bridge }) }))

const prompt = {
  id: 'first',
  prompt: {
    kind: 'confirm', reason: 'frontend_exit', activity: { active: 2, pending: 1 },
    activityChanged: false, allowMinimizeToTray: true,
  },
} satisfies AppExitPromptMessage

async function renderDialog(language = 'zh-CN') {
  let notify: (message: AppExitPromptMessage) => void = () => undefined
  const reply = vi.fn()
  const setCloseBehavior = vi.fn()
  fixture.bridge = { onPrompt: callback => { notify = callback; return () => undefined }, reply, setCloseBehavior }
  const localized = i18n.cloneInstance({ lng: language })
  await localized.changeLanguage(language)
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <I18nextProvider i18n={localized}><AppExitDialog closeBehavior="exit" /></I18nextProvider>
  </ConfigProvider>)
  return { show: (message: AppExitPromptMessage) => act(() => notify(message)), reply, setCloseBehavior }
}

test('同一主题弹窗展示退出影响和活动数量，提交在主进程处理期间保持忙碌', async () => {
  const { show, reply, setCloseBehavior } = await renderDialog()
  expect(setCloseBehavior).toHaveBeenCalledWith('exit')
  show(prompt)
  const dialog = screen.getByRole('dialog')
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(dialog).toHaveTextContent('Coding Agent 有 2 个任务在运行，1 项待答或待确认。')
  expect(reply).toHaveBeenCalledWith('first', 'presented')
  const exit = within(dialog).getByRole('button', { name: '退出并断开' })
  fireEvent.click(exit)
  fireEvent.click(exit)
  expect(reply.mock.calls.filter(([, result]) => result === 'confirm')).toEqual([['first', 'confirm']])
  expect(within(dialog).getByRole('button', { name: '最小化到托盘' })).toBeDisabled()
  expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
  expect(dialog).toBeInTheDocument()
})

test('刷新待答数量时沿用当前弹窗，旧请求撤下消息无法关闭新弹窗', async () => {
  const { show, reply } = await renderDialog()
  show(prompt)
  const updated: AppExitPromptMessage = {
    id: 'second',
    prompt: {
      kind: 'confirm', reason: 'frontend_exit', activity: { active: 0, pending: 2 },
      activityChanged: true, allowMinimizeToTray: true,
    },
  }
  show(updated)
  show({ id: 'first', prompt: null })
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(screen.getByRole('status')).toHaveTextContent('Coding Agent 状态已更新，当前有 2 项待答或待确认。')
  expect(screen.getByRole('dialog')).not.toHaveTextContent('个任务在运行')
  fireEvent.click(screen.getByRole('button', { name: '最小化到托盘' }))
  expect(reply).toHaveBeenLastCalledWith('second', 'minimize_to_tray')
  show({ id: 'second', prompt: null })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('没有活动时沿用原有退出文案与两个底部按钮，右上角关闭会取消退出', async () => {
  const { show, reply } = await renderDialog()
  show({ id: 'idle', prompt: { ...prompt.prompt, activity: { active: 0, pending: 0 } } })
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('退出将断开连接，传输和端口转发可能中断。')
  expect(dialog).not.toHaveTextContent('Coding Agent')
  expect(within(dialog).getByRole('button', { name: '退出并断开' })).toBeEnabled()
  expect(within(dialog).getByRole('button', { name: '最小化到托盘' })).toBeEnabled()
  const close = within(dialog).getByRole('button', { name: 'Close' })
  expect(within(dialog).getAllByRole('button').filter(button => button !== close)).toHaveLength(2)
  fireEvent.click(close)
  expect(reply).toHaveBeenLastCalledWith('idle', 'cancel')
})

test('英文摘要根据任务数量选择单复数，并略去空类别', async () => {
  const { show } = await renderDialog('en-US')
  show({ id: 'en', prompt: { ...prompt.prompt, activity: { active: 1, pending: 0 } } })
  expect(screen.getByRole('dialog')).toHaveTextContent('Coding Agent has 1 running task.')
  expect(screen.getByRole('dialog')).not.toHaveTextContent('awaiting a response')
})
