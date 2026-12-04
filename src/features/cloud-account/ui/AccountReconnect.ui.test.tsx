import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { act, screen, waitFor } from '@testing-library/react'
import { beforeAll, expect, test, vi } from 'vitest'
import type { CloudDevice, CloudSessionPage, CloudStatus } from '#common/contracts'
import { CloudState, type CloudGateway } from '#entities/cloud'
import { changeLanguage } from '#shared/i18n'
import { AccountDevices } from './AccountDevices'
import { AccountSecurity } from './AccountSecurity'

beforeAll(async () => { await changeLanguage('zh-CN') })
const ready: CloudStatus = { revision: 1, generation: 'fixture', configured: true, authenticated: true, user_id: 'fixture', phase: 'ready', device_status: 'active', confirmed: false, auto_sync: false, pending: 0, conflicts: 0 }
const device = (name: string): CloudDevice => ({ id: name, name, platform: 'android', user_id: 'fixture', signing_key: '', recipient: '', status: 'active', created_at: '2026-09-30T00:00:00Z' })
const sessionPage = (id: string): CloudSessionPage => ({
  items: [{ id, device_id: id, kind: 'client', platform: 'android', created_at: '2026-09-30T00:00:00Z', expires_at: '2026-10-01T00:00:00Z', state: 'active', current: false }],
  server_time: '2026-09-30T00:00:00Z', next: '', has_more: false,
})
const run = async <T,>(action: () => Promise<T>) => action()
function gateway(overrides: Partial<CloudGateway> = {}) {
  const state = new CloudState()
  state.accept(ready)
  const api = { getStatus: state.snapshot, subscribeStatus: state.subscribe, security: vi.fn(async () => ({ account: { contract: 'cloud-authorization-v1', managed_recovery: false, mfa_enabled: false, mfa_revision: '0' }, recovery: { policy: { workspace_id: 'fixture', revision: '0', status: 'disabled', updated_at: '2026-10-01T00:00:00Z' }, available: false }, membership_initialized: false, keys_verified: false })), deviceRequests: vi.fn(async () => []), recoveryOperations: vi.fn(async () => []), createDeviceRequest: vi.fn(), createRecovery: vi.fn(),
    mfaStatus: vi.fn(async () => ({ server_time: new Date().toISOString(), enabled: false, revision: '0', backup_codes_remaining: 0 })), devices: vi.fn(async () => [device('设备已更新')]), sessionPage: vi.fn(async () => sessionPage('会话已更新')), rekeyStatus: vi.fn(async () => ({ status: 'staging', completed: 2, total: 5 })), auth: vi.fn(), rekey: vi.fn(), ...overrides } as CloudGateway
  const reconnect = () => {
    const revision = state.snapshot()!.revision
    state.accept({ ...ready, revision: revision + 1, phase: 'blocked', error_code: 'network_unavailable' })
    state.accept({ ...ready, revision: revision + 2 })
  }
  return { api, state, reconnect }
}

test('重连自动恢复设备、会话和轮换状态且不执行授权写操作', async () => {
  const { api, reconnect } = gateway()
  vi.mocked(api.devices).mockRejectedValueOnce(new Error('network_unavailable'))
  vi.mocked(api.sessionPage).mockRejectedValueOnce(new Error('network_unavailable'))
  vi.mocked(api.rekeyStatus).mockRejectedValueOnce(new Error('network_unavailable'))
  render(<><AccountDevices api={api} status={ready} busy={false} run={run} /><AccountSecurity api={api} status={ready} busy={false} run={run} /></>)
  expect(await screen.findByText('设备列表加载失败，请刷新重试。')).toBeInTheDocument()
  expect(await screen.findByText('登录会话加载失败，请刷新重试。')).toBeInTheDocument()
  expect(await screen.findByText('密钥轮换状态加载失败，请刷新重试。')).toBeInTheDocument()
  act(reconnect)
  expect(await screen.findByText('设备已更新', { selector: 'strong' })).toBeInTheDocument()
  expect(await screen.findByText('会话已更新', { selector: 'strong' })).toBeInTheDocument()
  expect(await screen.findByText(new RegExp('2 / 5'))).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(api.devices).toHaveBeenCalledTimes(2)
  expect(api.sessionPage).toHaveBeenCalledTimes(2)
  expect(api.rekeyStatus).toHaveBeenCalledTimes(2)
  expect(api.auth).not.toHaveBeenCalled()
  expect(api.rekey).not.toHaveBeenCalled()
})

test('恢复期间迟到的旧列表响应不能覆盖新设备和新会话', async () => {
  let finishDevices!: (items: CloudDevice[]) => void
  let finishSessions!: (page: CloudSessionPage) => void
  const { api, reconnect } = gateway()
  vi.mocked(api.devices).mockImplementationOnce(() => new Promise((done) => { finishDevices = done }))
  vi.mocked(api.sessionPage).mockImplementationOnce(() => new Promise((done) => { finishSessions = done }))
  render(<><AccountDevices api={api} status={ready} busy={false} run={run} /><AccountSecurity api={api} status={ready} busy={false} run={run} /></>)
  act(reconnect)
  await screen.findByText('设备已更新', { selector: 'strong' })
  await screen.findByText('会话已更新', { selector: 'strong' })
  await act(async () => { finishDevices([device('旧设备')]); finishSessions(sessionPage('旧会话')) })
  expect(screen.queryByText('旧设备', { selector: 'strong' })).not.toBeInTheDocument()
  expect(screen.queryByText('旧会话', { selector: 'strong' })).not.toBeInTheDocument()
})

test('会话刷新成功不能掩盖轮换读取失败，下一次恢复分别清除错误', async () => {
  const { api, reconnect } = gateway()
  vi.mocked(api.rekeyStatus).mockRejectedValueOnce(new Error('network_unavailable'))
  render(<AccountSecurity api={api} status={ready} busy={false} run={run} />)
  await screen.findByText('会话已更新', { selector: 'strong' })
  expect(await screen.findByText('密钥轮换状态加载失败，请刷新重试。')).toBeInTheDocument()
  act(reconnect)
  await screen.findByText(new RegExp('2 / 5'))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
})
