import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { CodingAgentConnection } from './CodingAgentConnection'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const installed = { id: 'original', kind: 'path', path: '/codex', version: 'codex-cli fixture', available: true }
const saved = { installation_id: installed.id, executable: '', recent_directories: [] }

test('重新检测时原安装消失，不静默切换到其他程序', async () => {
  const user = userEvent.setup()
  const api = {
    discover: vi.fn().mockResolvedValueOnce([installed]).mockResolvedValueOnce([{ ...installed, id: 'replacement' }]),
    connect: vi.fn(),
  }
  render(<CodingAgentConnection api={api as unknown as CodingAgentGateway} settings={saved} onConnected={vi.fn()} onSave={vi.fn()} onError={vi.fn()} />)
  const connect = screen.getByRole('button', { name: 'codingAgent.connect' })
  await waitFor(() => expect(connect).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'codingAgent.detect' }))
  await screen.findByText('codingAgent.installationUnavailable')
  expect(connect).toBeDisabled()
  await user.click(connect)
  expect(api.connect).not.toHaveBeenCalled()
})

test('偏好迟到时显示保存路径，编辑路径后不能使用旧检测结果连接', async () => {
  const user = userEvent.setup()
  const api = { discover: vi.fn().mockResolvedValue([installed]), connect: vi.fn() }
  const props = { api: api as unknown as CodingAgentGateway, onConnected: vi.fn(), onSave: vi.fn(), onError: vi.fn() }
  const view = render(<CodingAgentConnection {...props} />)
  view.rerender(<CodingAgentConnection {...props} settings={{ ...saved, executable: '/saved/codex' }} />)
  const connect = screen.getByRole('button', { name: 'codingAgent.connect' })
  await waitFor(() => expect(connect).toBeEnabled())
  const path = screen.getByRole('textbox')
  expect(path).toHaveValue('/saved/codex')
  await user.type(path, '-other')
  expect(connect).toBeDisabled()
  expect(api.connect).not.toHaveBeenCalled()
})

test('连接后保存选定安装来源，持久化失败也保留已建立的连接并反馈错误', async () => {
  const user = userEvent.setup()
  const snapshot = { connection: { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }, sequence: 1, sessions: [], interactions: [], closing: false }
  const api = { discover: vi.fn().mockResolvedValue([installed]), connect: vi.fn().mockResolvedValue(snapshot) }
  const props = { api: api as unknown as CodingAgentGateway, settings: saved, onConnected: vi.fn(), onSave: vi.fn().mockRejectedValue(new Error('保存偏好失败')), onError: vi.fn() }
  render(<CodingAgentConnection {...props} />)
  const connect = screen.getByRole('button', { name: 'codingAgent.connect' })
  await waitFor(() => expect(connect).toBeEnabled())
  await user.click(connect)
  await waitFor(() => expect(props.onError).toHaveBeenCalledWith('保存偏好失败'))
  expect(props.onConnected).toHaveBeenCalledWith(snapshot)
  expect(props.onSave).toHaveBeenCalledWith({ installation_id: saved.installation_id, executable: saved.executable })
  expect(api.connect).toHaveBeenCalledExactlyOnceWith(installed.id, '')
})
