import { act, fireEvent, render, screen } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import { beforeAll, expect, test, vi } from 'vitest'
import type { RemoteFileTransferBridge, RemoteResult, RemoteTransferSnapshot, RemoteTransferTask } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { deferred, ok } from '../../../../test/remotePolicyEditor'
import { RemoteFileTransferPanel } from './RemoteFileTransferPanel'

beforeAll(async () => { await changeLanguage('zh-CN') })

const parent = { generation: 'account', connection_id: 'link', connection_generation: '2' }
const task: RemoteTransferTask = {
  direction: 'send', id: 'task', name: '测试.txt', source_id: 'self', share_id: 'batch', peer_id: 'peer',
  connection_id: 'link', state: 'running', bytes: '128', total_bytes: '1024',
}
const files = [new File(['hello'], task.name)]

async function openPanel(overrides: Partial<RemoteFileTransferBridge>) {
  const bridge: RemoteFileTransferBridge = {
    view: async () => ok({ available: true, tasks: [] }),
    directory: async () => ok({ path: '/downloads', default: true }),
    destination: async () => ok({ path: '/downloads' }),
    send: vi.fn(), action: vi.fn(), delete: vi.fn(), reveal: vi.fn(), changeDirectory: vi.fn(), openDirectory: vi.fn(),
    ...overrides,
  }
  await act(async () => {
    render(<ConfigProvider theme={{ token: { motion: false } }} button={{ autoInsertSpace: false }}>
      <App><RemoteFileTransferPanel parent={parent} bridge={bridge} peer="测试设备" onClose={vi.fn()} /></App>
    </ConfigProvider>)
  })
  return screen.getByRole('dialog')
}

test('直传粘贴仅消费一次，操作回执立即更新且不会被旧查询覆盖', async ({ onTestFinished }) => {
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })
  const stale = deferred<RemoteResult<RemoteTransferSnapshot>>()
  const view = vi.fn<RemoteFileTransferBridge['view']>().mockResolvedValueOnce(ok({ available: true, tasks: [] }))
    .mockReturnValueOnce(stale.promise).mockResolvedValue(ok({ available: true, tasks: [{ ...task, bytes: '1024' }] }))
  const pending = deferred<RemoteResult<RemoteTransferTask>>()
  const send = vi.fn().mockReturnValue(pending.promise)
  const action = vi.fn().mockResolvedValue(ok({ ...task, state: 'paused', bytes: '64' }))
  const dialog = await openPanel({ view, send, action })
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(view).toHaveBeenCalledTimes(2)
  expect(fireEvent.keyDown(dialog, { code: 'KeyV', ctrlKey: true, repeat: true })).toBe(false)
  fireEvent.paste(dialog, { clipboardData: { files } })
  fireEvent.paste(dialog, { clipboardData: { files } })
  fireEvent.drop(dialog, { dataTransfer: { files } })
  expect(send).toHaveBeenCalledExactlyOnceWith(parent, 'clipboard')
  await act(async () => pending.resolve(ok(task)))
  expect(screen.getByText('12%')).toBeVisible()
  await act(async () => stale.resolve(ok({ available: true, tasks: [] })))
  expect(screen.getByText(task.name)).toBeVisible()
  await act(() => vi.advanceTimersByTimeAsync(1000))
  expect(screen.getByText('99%')).toBeVisible()
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(view).toHaveBeenCalledTimes(4)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '暂停' })) })
  expect(action).toHaveBeenCalledExactlyOnceWith(parent, task.id, 'pause')
  expect(screen.getByText('已暂停')).toBeVisible()
  expect(screen.getByText('6%')).toBeVisible()
})

test('连接恢复期间禁止拖放和粘贴，恢复后允许再次发送', async ({ onTestFinished }) => {
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })
  const view = vi.fn<RemoteFileTransferBridge['view']>().mockResolvedValueOnce({ ok: false, code: 'remote_recovering' })
    .mockResolvedValue(ok({ available: true, tasks: [] }))
  const send = vi.fn().mockResolvedValue(ok(null))
  const dialog = await openPanel({ view, send })
  const dataTransfer = { files, types: ['Files'], dropEffect: 'copy' }
  fireEvent.dragOver(dialog, { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('none')
  fireEvent.drop(dialog, { dataTransfer })
  fireEvent.paste(dialog, { clipboardData: { files } })
  expect(send).not.toHaveBeenCalled()
  await act(() => vi.advanceTimersByTimeAsync(1000))
  fireEvent.dragOver(dialog, { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('copy')
  await act(async () => { fireEvent.drop(dialog, { dataTransfer }) })
  expect(send).toHaveBeenCalledExactlyOnceWith(parent, 'drop')
})
