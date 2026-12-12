import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { create } from '@bufbuild/protobuf'
import { InventorySchema, SessionSchema } from '@termous/remote-protocol'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { type RemoteClient, RemoteError, type Session } from '#entities/remote-control'
import { remoteCopy } from '#features/remote-control'
import { RemoteSessionPanels } from './RemoteSessionPanels'

vi.mock('#features/remote-control', async () => ({
  ...await vi.importActual<typeof import('#features/remote-control')>('#features/remote-control'),
  RemoteTerminal: function Terminal({ session }: { session: Session }) {
    const [value, setValue] = useState('')
    return <input aria-label={`草稿-${session.id}`} value={value} onChange={event => setValue(event.target.value)} />
  },
  RemoteFiles: () => <div>远端文件</div>, RemoteDesktop: () => <div>远端桌面</div>,
  RemoteHostKey: () => null,
}))

const copy = remoteCopy('zh-CN')
const tabs = ['one', 'two'].map(id => create(SessionSchema, { id, kind: 'ssh', state: 'connected', name: id }))
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo')
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
})
afterAll(() => {
  if (scrollToDescriptor) Object.defineProperty(HTMLElement.prototype, 'scrollTo', scrollToDescriptor)
  else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo
})

test('键盘切换复用标签导航，保留终端状态，关闭视图不触发切换', () => {
  const select = vi.fn(), close = vi.fn()
  const props = { connected: true, client: {} as RemoteClient, tabs, selected: 'one', copy, theme: 'dark' as const,
    name: (session: Session) => session.name, select, close, changed: vi.fn() }
  const view = render(<RemoteSessionPanels {...props} />)
  fireEvent.change(screen.getByLabelText('草稿-one'), { target: { value: '保留的输入' } })
  fireEvent.keyDown(screen.getByRole('tab', { name: /one/ }), { key: 'ArrowRight' })
  expect(select).toHaveBeenLastCalledWith('two')
  view.rerender(<RemoteSessionPanels {...props} selected="two" />)
  expect(screen.getByLabelText('草稿-one')).toHaveValue('保留的输入')
  const tab = screen.getByRole('tab', { name: /two/ })
  select.mockClear()
  fireEvent.click(within(tab.closest('[data-session-tab-root]') as HTMLElement).getByRole('button', { name: copy.closeView }))
  expect(close).toHaveBeenCalledWith('two')
  expect(select).not.toHaveBeenCalled()
})

test('终端和文件标签只显示当前会话，切回时保留原有内容', () => {
  const files = create(SessionSchema, { id: 'files', kind: 'files', state: 'connected', name: 'files' })
  const props = { client: {} as RemoteClient, tabs: [tabs[0]!, files], copy, theme: 'dark' as const,
    name: (session: Session) => session.name, select: vi.fn(), close: vi.fn(), changed: vi.fn() }
  const view = render(<RemoteSessionPanels {...props} selected="one" />)
  const terminal = screen.getByLabelText('草稿-one')
  expect(screen.getByRole('tabpanel')).toContainElement(terminal)
  view.rerender(<RemoteSessionPanels {...props} selected="files" />)
  expect(screen.getByRole('tabpanel')).toHaveTextContent('远端文件')
  expect(terminal).not.toBeVisible()
  view.rerender(<RemoteSessionPanels {...props} selected="one" />)
  expect(screen.getByRole('tabpanel')).toContainElement(terminal)
})

test('远控会话列表按清单展示配置、来源和指纹确认，并切换已打开的视图', async () => {
  const target = create(SessionSchema, {
    id: 'maintenance', hostId: 'host', profileId: 'profile', kind: 'ssh',
    state: 'waiting_host_trust', origin: 'remote', name: '维护终端',
  })
  const inventory = create(InventorySchema, {
    hosts: [{ id: 'host', name: '服务器', connections: [{ id: 'profile', kind: 'ssh', name: '只读维护' }] }],
    sessions: [tabs[0]!, target],
  })
  const select = vi.fn()
  render(<RemoteSessionPanels client={{} as RemoteClient} tabs={[tabs[0]!, target]} inventory={inventory}
    selected="one" copy={copy} theme="dark" name={session => session.name} select={select} close={vi.fn()} changed={vi.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: copy.sessionList }))
  const row = await screen.findByRole('menuitemradio', { name: /^维护终端/ })
  expect(within(row).getByTitle(`只读维护 · ${copy.remoteSession}`)).toHaveTextContent(`只读维护·${copy.remoteSession}`)
  expect(row).toHaveTextContent(copy.sessionWaitingForTrust)
  fireEvent.click(row)
  expect(select).toHaveBeenCalledExactlyOnceWith(target.id)
})

test('远控恢复期间使用默认会话图标，连接可读后加载自定义图标', async () => {
  const session = create(SessionSchema, { id: 'terminal-icon', kind: 'ssh', state: 'connected', hostId: 'host' })
  const inventory = create(InventorySchema, {
    hosts: [{ id: 'host', name: '服务器', iconId: 'custom' }],
    sessions: [session],
  })
  const load = vi.fn(async () => new Blob())
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:recovered-host'
    static revokeObjectURL = revoke
  })
  const client = { hostIcons: { load }, connection: { state: 'recovering' } } as unknown as RemoteClient
  const props = { client, inventory, tabs: [session], selected: session.id, copy, theme: 'dark' as const,
    name: () => '测试终端', select: vi.fn(), close: vi.fn(), changed: vi.fn() }
  const view = render(<RemoteSessionPanels {...props} connected={false} />)
  try {
    const tab = screen.getByRole('tab')
    expect(tab.querySelector('.lucide-terminal')).not.toBeNull()
    expect(load).not.toHaveBeenCalled()
    view.rerender(<RemoteSessionPanels {...props} connected />)
    await waitFor(() => expect(tab.querySelector('img')).toHaveAttribute('src', 'blob:recovered-host'))
    expect(load).toHaveBeenCalledExactlyOnceWith('host', 'custom')
  } finally {
    view.unmount()
    vi.unstubAllGlobals()
  }
  expect(revoke).toHaveBeenCalledWith('blob:recovered-host')
})

test.each(['remote_session_identity_changed', 'remote_resource_forbidden'])('会话移出清单后按原标识补读并区分重连和撤权（%s）', async code => {
  const session = create(SessionSchema, {
    id: 'terminal', generation: 5n, kind: 'ssh', state: 'connected', hostId: 'host', profileId: 'profile',
  })
  const snapshot = () => create(InventorySchema, { revision: 4n, hosts: [{
    id: 'host', connections: [{ id: 'profile', kind: 'ssh', available: code === 'remote_session_identity_changed' }],
  }] })
  const request = vi.fn().mockRejectedValue(new RemoteError(code))
  const reconnect = vi.fn()
  const props = {
    client: { request } as unknown as RemoteClient, tabs: [session], selected: session.id, copy,
    theme: 'dark' as const, name: () => '测试终端', select: vi.fn(), close: vi.fn(), changed: vi.fn(), reconnect,
  }
  const view = render(<RemoteSessionPanels {...props} inventory={snapshot()} />)
  expect(await screen.findByText(code === 'remote_resource_forbidden' ? copy.accessRemoved : copy.sessionNeedsReconnect)).toBeVisible()
  expect(request).toHaveBeenCalledWith({ operation: { case: 'session', value: { action: 'read', sessionId: 'terminal', generation: 5n } } })
  view.rerender(<RemoteSessionPanels {...props} inventory={snapshot()} />)
  expect(request).toHaveBeenCalledTimes(1)
  if (code === 'remote_session_identity_changed') {
    fireEvent.click(screen.getByRole('button', { name: copy.reconnect }))
    expect(reconnect).toHaveBeenCalledWith(session)
  } else {
    expect(screen.queryByRole('button', { name: copy.reconnect })).toBeNull()
  }
})
