import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, expect, test, vi } from 'vitest'
import type { CloudSessionEntry, CloudSessionPage, CloudStatus } from '#common/contracts'
import { CloudState, type CloudGateway } from '#entities/cloud'
import { TermousApiError } from '#shared/api'
import { changeLanguage } from '#shared/i18n'
import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { AccountSecurity } from './AccountSecurity'
import { AccountSessions } from './AccountSessions'

beforeAll(async () => { await changeLanguage('zh-CN') })

const account: CloudStatus = { revision: 1, generation: 'fixture', configured: true, authenticated: true, phase: 'ready', confirmed: true, auto_sync: false, pending: 0, conflicts: 0 }
const now = '2026-12-04T00:00:00Z'
const run = async <T,>(action: () => Promise<T>) => action()
const mfaValue = { enabled: false, revision: '1', server_time: now, verified_until: '2026-12-04T00:05:00Z', backup_codes_remaining: 0 }
const mfa = { value: mfaValue, loading: false, error: false, reload: vi.fn(async () => mfaValue), accept: vi.fn() }
const entry = (id: string, overrides: Partial<CloudSessionEntry> = {}): CloudSessionEntry => ({
  id, device_id: id, device_name: id, kind: 'client', platform: 'windows', created_at: now,
  expires_at: '2026-12-05T00:00:00Z', current: false, state: 'active', ...overrides,
})
const page = (items: CloudSessionEntry[], next = ''): CloudSessionPage => ({ items, next, has_more: Boolean(next), server_time: now })

function fixture(first: CloudSessionPage) {
  const state = new CloudState()
  state.accept(account)
  const api = {
    getStatus: state.snapshot, subscribeStatus: state.subscribe,
    sessionPage: vi.fn<CloudGateway['sessionPage']>(async () => first),
    revokeSession: vi.fn<CloudGateway['revokeSession']>(async () => undefined),
    sessions: vi.fn<CloudGateway['sessions']>(async () => []),
    mfaStatus: vi.fn<CloudGateway['mfaStatus']>(async () => mfaValue),
    rekeyStatus: vi.fn<CloudGateway['rekeyStatus']>(async () => ({ status: '', completed: 0, total: 0 })),
  }
  const renderSessions = (generation = account.generation) => <AccountSessions api={api as unknown as CloudGateway} generation={generation} busy={false} mfa={mfa} refreshRevision={0} run={run} />
  return { api, renderSessions, state }
}

test('上一页取消下一页的请求，迟到的结果无法覆盖当前记录', async () => {
  let complete!: (next: CloudSessionPage) => void
  const { api, renderSessions } = fixture(page([entry('当前记录', {
    current: true, platform: 'ios', login_ip: '2001:db8::1', client_version: '1.8.0-dev', valid_until: '2026-12-04T02:00:00Z',
  })], 'next-cursor'))
  render(renderSessions())
  expect(await screen.findByText('当前记录')).toBeInTheDocument()
  expect(screen.getByText('2001:db8::1')).toBeInTheDocument()
  const row = screen.getByRole('listitem')
  expect(within(row).getByText('登录时间')).toBeVisible()
  expect(within(row).getByText('登录 IP')).toBeVisible()
  const version = within(row).getByTitle('版本 v1.8.0-dev')
  expect(within(version).getByText('v1.8.0-dev')).toBeVisible()
  expect(version.parentElement).toContainElement(within(row).getByText('当前记录'))
  const current = within(row).getByTitle('当前登录')
  expect(version.parentElement).toContainElement(current)
  expect(within(current).getByText('当前登录')).toBeVisible()
  const platform = within(row).getByRole('img', { name: 'iOS' })
  expect(platform).toBeVisible()
  expect(row.firstElementChild).toContainElement(platform)
  expect(row.querySelectorAll('time')).toHaveLength(1)
  expect(row.querySelector('time')).toHaveAttribute('datetime', now)
  expect(screen.queryByRole('button', { name: /^撤\s*销$/ })).not.toBeInTheDocument()

  api.sessionPage.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
  fireEvent.click(screen.getByRole('button', { name: '下一页' }))
  const signal = api.sessionPage.mock.calls[1][2]
  expect(api.sessionPage).toHaveBeenLastCalledWith(account.generation, 'next-cursor', signal)
  const previous = screen.getByRole('button', { name: '上一页' })
  expect(previous).toBeEnabled()
  fireEvent.click(previous)
  expect(signal?.aborted).toBe(true)
  await act(async () => { complete(page([entry('已取消的结果')])) })
  expect(screen.queryByText('已取消的结果')).not.toBeInTheDocument()
  expect(await screen.findByText('当前记录')).toBeInTheDocument()
})

test('离开安全标签后取消查询，重新打开只展示新账号的记录', async () => {
  let complete!: (next: CloudSessionPage) => void
  const { api, state } = fixture(page([entry('新账号的记录')]))
  api.sessionPage.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
  const view = (status: CloudStatus, active: boolean) => <AccountSecurity api={api as unknown as CloudGateway} status={status} active={active} busy={false} run={run} />
  const { rerender } = render(view(account, true))
  await waitFor(() => expect(api.sessionPage).toHaveBeenCalledTimes(1))
  const signal = api.sessionPage.mock.calls[0][2]
  rerender(view(account, false))
  expect(signal?.aborted).toBe(true)
  const next = { ...account, revision: 2, generation: 'different' }
  act(() => state.accept(next))
  rerender(view(next, true))
  await act(async () => { complete(page([entry('旧账号的记录')])) })
  expect(screen.queryByText('旧账号的记录')).not.toBeInTheDocument()
  expect(await screen.findByText('新账号的记录')).toBeInTheDocument()
  expect(api.sessionPage).toHaveBeenLastCalledWith(next.generation, '', expect.any(AbortSignal))
})

test('服务端会话截止点生效后暂停撤销，七天截止的旧记录即使补读失败也消失', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
  try {
    const first = page([
      entry('有效期将到的会话', { valid_until: '2026-12-04T00:00:01Z' }),
      entry('留存期将到的会话', { state: 'revoked', history_expires_at: '2026-12-04T00:00:02Z' }),
    ])
    const { api, renderSessions } = fixture(first)
    api.sessionPage.mockResolvedValueOnce(first).mockRejectedValue(new Error('network_unavailable'))
    await act(async () => { render(renderSessions()) })
    const revoke = screen.getByRole('button', { name: /^撤\s*销$/ })
    expect(revoke).toBeEnabled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1001) })
    expect(screen.getByText('待确认')).toBeInTheDocument()
    expect(revoke).toBeDisabled()
    expect(screen.getByText('留存期将到的会话')).toBeInTheDocument()
    await act(async () => { await vi.advanceTimersByTimeAsync(1001) })
    expect(screen.queryByText('留存期将到的会话')).not.toBeInTheDocument()
    expect(api.sessionPage).toHaveBeenCalledTimes(3)
  } finally {
    vi.useRealTimers()
  }
})

test('撤销成功与后续列表失败分别提示，禁止重复使用旧会话记录', async () => {
  let completeRevoke!: () => void
  let completeOldRead!: (next: CloudSessionPage) => void
  const active = page([entry('另一台设备')])
  const { api, renderSessions } = fixture(active)
  api.revokeSession.mockImplementationOnce(() => new Promise(resolve => { completeRevoke = resolve }))
  render(renderSessions())
  await screen.findByText('另一台设备')
  fireEvent.click(screen.getByRole('button', { name: /^撤\s*销$/ }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: /^撤\s*销$/ }))
  await waitFor(() => expect(api.revokeSession).toHaveBeenCalledExactlyOnceWith(account.generation, '另一台设备'))
  api.sessionPage.mockImplementationOnce(() => new Promise(resolve => { completeOldRead = resolve }))
  act(() => window.dispatchEvent(new Event('focus')))
  const signal = api.sessionPage.mock.calls[1][2]
  expect(signal?.aborted).toBe(false)
  api.sessionPage.mockRejectedValueOnce(new Error('network_unavailable'))
  await act(async () => { completeRevoke() })
  expect(signal?.aborted).toBe(true)
  await act(async () => { completeOldRead(active) })
  expect(await screen.findByText('登录会话已撤销')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('登录会话加载失败，请刷新重试。')
  expect(screen.queryByText('另一台设备')).not.toBeInTheDocument()
})

test('旧服务显示分页不可用，保留已有的账号入口', async () => {
  const { api, renderSessions } = fixture(page([]))
  api.sessionPage.mockRejectedValueOnce(new TermousApiError('云服务尚未提供会话分页', 'CLOUD_SESSIONS_PAGE_UNAVAILABLE', 501))
  render(renderSessions())
  expect(await screen.findByText('当前云服务版本尚未提供登录会话分页。')).toBeInTheDocument()
  expect(screen.queryByText('暂无登录会话')).not.toBeInTheDocument()
  expect(api.sessions).not.toHaveBeenCalled()
})
