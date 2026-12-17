import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { TermousApiError } from '#shared/api'
import { renderWithFeedback as render } from '../../../../test/renderWithFeedback'
import { CodingAgentEngines } from './CodingAgentEngines'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const installed = { id: 'original', kind: 'path', path: '/codex', version: 'codex-cli fixture', available: true }
const settings = { installation_id: '', executable: '', recent_directories: [] }
const connection = { source_id: '', generation: '', state: 'disconnected', capabilities: {} } as const

function fixture(discover = vi.fn().mockResolvedValue([installed])) {
  const snapshot = { connection: { ...connection, source_id: 'source', generation: 'one', state: 'connected' }, sequence: 1, sessions: [], interactions: [], closing: false }
  const api = { discover, connect: vi.fn().mockResolvedValue(snapshot), saveSettings: vi.fn() }
  const props = { api: api as unknown as CodingAgentGateway, connection, onConnected: vi.fn() }
  return { api, props, snapshot }
}

test('首次打开自动探测可用安装，点击即连接并保留自动选择', async () => {
  const user = userEvent.setup(), f = fixture(vi.fn().mockResolvedValue([{ ...installed, id: 'broken', available: false }, installed]))
  render(<CodingAgentEngines {...f.props} settings={settings} />)
  const entry = screen.getByRole('button', { name: /^Codex/ })
  await waitFor(() => expect(entry).toBeEnabled())
  expect(entry).toHaveAccessibleDescription(/engineAvailable/)
  expect(f.api.connect).not.toHaveBeenCalled()
  await user.click(entry)
  expect(f.api.connect).toHaveBeenCalledExactlyOnceWith(installed.id, '')
  expect(f.props.onConnected).toHaveBeenCalledExactlyOnceWith(f.snapshot)
  expect(f.api.saveSettings).not.toHaveBeenCalled()
})

test('重新检测时原安装消失，没有切换到其他程序', async () => {
  const user = userEvent.setup()
  const f = fixture(vi.fn().mockResolvedValueOnce([installed]).mockResolvedValueOnce([{ ...installed, id: 'replacement' }]))
  render(<CodingAgentEngines {...f.props} settings={{ ...settings, installation_id: installed.id }} />)
  const entry = screen.getByRole('button', { name: /^Codex/ })
  await waitFor(() => expect(entry).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'codingAgent.detect' }))
  await screen.findByText('codingAgent.installationUnavailable')
  expect(entry).toBeDisabled()
  expect(entry).toHaveAccessibleDescription('codingAgent.engineUnavailable')
  expect(f.api.connect).not.toHaveBeenCalled()
})

test('已保存的配置来源与 Windows App 合并后仍按配置来源启动', async () => {
  const f = fixture(vi.fn().mockResolvedValue([{ ...installed, id: 'app', kind: 'windows-app', alias_ids: ['configured'] }]))
  render(<CodingAgentEngines {...f.props} settings={{ ...settings, installation_id: 'configured' }} />)
  const entry = screen.getByRole('button', { name: /^Codex/ })
  await waitFor(() => expect(entry).toBeEnabled())
  await userEvent.setup().click(entry)
  expect(f.api.connect).toHaveBeenCalledExactlyOnceWith('configured', '')
})

test('路径变更后只使用当前路径的探测结果，启动失败仍可重试', async () => {
  const user = userEvent.setup()
  const explicit = { ...installed, id: 'explicit', kind: 'selected', path: '/chosen/codex' }
  let finish!: (value: typeof installed[]) => void
  const discover = vi.fn().mockResolvedValueOnce([installed]).mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue([installed, explicit])
  const f = fixture(discover)
  f.api.connect.mockRejectedValueOnce(new Error('startup failed'))
  const view = render(<CodingAgentEngines {...f.props} settings={settings} />)
  const entry = screen.getByRole('button', { name: /^Codex/ })
  await waitFor(() => expect(entry).toBeEnabled())
  view.rerender(<CodingAgentEngines {...f.props} settings={{ ...settings, executable: explicit.path }} />)
  expect(entry).toBeDisabled()
  await user.click(entry)
  expect(f.api.connect).not.toHaveBeenCalled()
  finish([installed, explicit])
  await waitFor(() => expect(entry).toBeEnabled())
  await user.click(entry)
  expect(await screen.findByRole('alert')).toHaveTextContent('startup failed')
  await waitFor(() => expect(entry).toBeEnabled())
  await user.click(entry)
  expect(f.api.connect.mock.calls).toEqual([[explicit.id, explicit.path], [explicit.id, explicit.path]])
  expect(f.props.onConnected).toHaveBeenCalledExactlyOnceWith(f.snapshot)
})

test('切回原路径时等待新的探测，迟到的其他路径结果不能启用连接', async () => {
  const custom = { ...installed, id: 'custom', kind: 'selected', path: '/other/codex' }
  let finishOther!: (items: typeof installed[]) => void
  let finishCurrent!: (items: typeof installed[]) => void
  const discover = vi.fn().mockResolvedValueOnce([installed])
    .mockImplementationOnce(() => new Promise(resolve => { finishOther = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { finishCurrent = resolve }))
  const f = fixture(discover)
  const view = render(<CodingAgentEngines {...f.props} settings={settings} />)
  const entry = screen.getByRole('button', { name: 'Codex' })
  await waitFor(() => expect(entry).toBeEnabled())
  view.rerender(<CodingAgentEngines {...f.props} settings={{ ...settings, executable: custom.path }} />)
  view.rerender(<CodingAgentEngines {...f.props} settings={settings} />)
  expect(discover.mock.calls[1][1].aborted).toBe(true)
  expect(entry).toBeDisabled()
  await act(async () => finishOther([custom]))
  expect(entry).toBeDisabled()
  await act(async () => finishCurrent([]))
  expect(entry).toHaveAccessibleDescription('codingAgent.engineUnavailable')
  expect(f.api.connect).not.toHaveBeenCalled()
})

test('断开清理期间不会探测或启动，清理完成后重新检测', async () => {
  const user = userEvent.setup(), f = fixture()
  const view = render(<CodingAgentEngines {...f.props} settings={settings} closing />)
  const entry = screen.getByRole('button', { name: 'Codex' })
  expect(entry).toBeDisabled()
  expect(entry).toHaveAccessibleDescription('codingAgent.disconnecting')
  await user.click(entry)
  expect(f.api.discover).not.toHaveBeenCalled()
  expect(f.api.connect).not.toHaveBeenCalled()
  view.rerender(<CodingAgentEngines {...f.props} settings={settings} closing={false} />)
  await waitFor(() => expect(entry).toBeEnabled())
  expect(f.api.discover).toHaveBeenCalledTimes(1)
})

test('启动失败后的清理提示在原实例回收后撤下', async () => {
  const user = userEvent.setup(), f = fixture()
  const retryDisconnect = vi.fn().mockResolvedValue(undefined)
  f.api.connect.mockRejectedValueOnce(new TermousApiError('cleanup failed', 'CODING_AGENT_ERROR', 400, {
    operation: 'disconnect', stage: 'process_close', reason: 'cleanup_failed', generation: 'failed-connection',
  }))
  const view = render(<CodingAgentEngines {...f.props} settings={settings} retryDisconnect={retryDisconnect} />)
  const entry = screen.getByRole('button', { name: 'Codex' })
  await waitFor(() => expect(entry).toBeEnabled())
  await user.click(entry)
  const retry = await screen.findByRole('button', { name: 'codingAgent.diagnostic.retryDisconnect' })
  await user.click(retry)
  expect(retryDisconnect).toHaveBeenCalledOnce()
  view.rerender(<CodingAgentEngines {...f.props} connection={{ ...connection, generation: 'failed-connection' }} settings={settings} retryDisconnect={retryDisconnect} />)
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(entry).toBeEnabled()
})
