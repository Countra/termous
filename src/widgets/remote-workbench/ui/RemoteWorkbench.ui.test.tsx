import { create, toBinary } from '@bufbuild/protobuf'
import { EnvelopeSchema } from '@termous/remote-protocol'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { RemoteConnection, RemoteWindowBridge } from '#common/contracts'
import type { RemoteClient } from '#entities/remote-control'
import type { RemoteDesktopMediaChanged } from '#entities/remote-desktop'
import { changeLanguage } from '#shared/i18n'
import { RemoteWorkbench } from './RemoteWorkbench'

const mediaFixture = vi.hoisted(() => ({ changed: undefined as RemoteDesktopMediaChanged | undefined, client: undefined as RemoteClient | undefined }))
vi.mock('#features/coding-agent', () => ({ RemoteCodingWorkspace: () => <textarea aria-label="工作区草稿" /> }))
vi.mock('#features/desktop-workflows', () => ({
  RemoteWorkflowLoading: () => <div role="status">正在加载桌面自动化</div>,
  RemoteWorkflowWorkspace: ({ onDirtyChange }: { onDirtyChange(dirty: boolean): void }) => <>
    <button onClick={() => onDirtyChange(true)}>修改流程</button>
    <button onClick={() => onDirtyChange(false)}>保存流程</button>
  </>,
}))
vi.mock('./RemoteSessionPanels', () => ({ RemoteSessionPanels: ({ client, selected, close, onMediaDetails }: { client: { connection: RemoteConnection }; selected: string; close(id: string): void; onMediaDetails?: RemoteDesktopMediaChanged }) => {
  mediaFixture.changed = onMediaDetails
  mediaFixture.client = client as RemoteClient
  return <div data-testid="session">{client.connection.id}:{selected}<button onClick={() => close(selected)}>关闭视图</button></div>
} }))

const toolsButton = { name: /^功能(?: · .+)?$/ }

async function openTool(name: string) {
  fireEvent.click(await screen.findByRole('button', toolsButton))
  const entry = await screen.findByRole('menuitem', { name })
  await waitFor(() => expect(entry).not.toHaveAttribute('aria-disabled', 'true'))
  fireEvent.click(entry)
}

function showSessions() {
  fireEvent.click(screen.getByRole('tab', { name: '会话' }))
}

test('新建桌面回执丢失按原操作号对账，不重复创建或从同配置的现有会话猜测', async () => {
  const inventory = { hosts: [{ id: 'host', name: '主机', connections: [{ id: 'profile', name: '配置', kind: 'desktop', engine: 'rdp', available: true }] }] }
  const connection = { id: 'parent', state: 'connected', scope: { generation: '1' }, capabilities: ['desktop-startup-recovery-v1'] }
  const create = vi.fn(), status = vi.fn()
  const bridge = {
    connection: async () => ({ ok: true, value: connection }),
    request: async (value: { createSession?: unknown; desktop?: unknown }) => {
      if (value.createSession) {
        create(value.createSession)
        return { ok: false, code: 'remote_request_timeout', uncertain: true }
      }
      if (value.desktop) {
        status(value.desktop)
        return { ok: true, value: { session: { id: 'created', profileId: 'profile', kind: 'desktop', engine: 'rdp' } } }
      }
      return { ok: true, value: { inventory } }
    },
    subscribe: () => () => {},
    localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  fireEvent.click(await within(screen.getByRole('complementary')).findByRole('button', { name: '打开桌面 · 主机 · 配置' }))
  expect(await screen.findByTestId('session')).toHaveTextContent('parent:created')
  expect(create).toHaveBeenCalledOnce()
  expect(status).toHaveBeenCalledExactlyOnceWith({ action: 'created_status', previousOperationId: create.mock.calls[0]![0].operationId, profileId: 'profile' })
})

test('主机排序保留搜索和最近选择，旧清单及无记录主机维持相对顺序', async () => {
  const key = 'termous.remote-workbench.host-sort.v1'
  const hosts = [{ name: 'Node10', recentRank: 2 }, { name: 'Node2' }, { name: 'Node1', recentRank: 1 }, { name: 'Node20' }].map(host => ({
    ...host, id: host.name,
    connections: [{ id: host.name, kind: 'ssh', name: 'deploy', available: true }],
  }))
  const bridge = {
    connection: async () => ({ ok: true, value: { id: 'connection', state: 'connected', scope: { generation: '1' } } }),
    request: async () => ({ ok: true, value: { inventory: { hosts } } }),
    subscribe: () => () => {},
    localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  const start = () => render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const sidebar = () => within(screen.getByRole('complementary'))
  const names = () => sidebar().getAllByRole('region', { name: /^Node/ }).map(item => item.getAttribute('aria-label'))
  const select = async (name: string) => {
    fireEvent.click(sidebar().getByRole('button', { name: /^主机排序/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name }))
  }
  const toggle = (direction: '升序' | '降序') =>
    fireEvent.click(sidebar().getByRole('button', { name: `切换为${direction}` }))
  localStorage.setItem(key, '"invalid"')
  const first = start()
  try {
    await sidebar().findByRole('region', { name: 'Node10' })
    expect(names()).toEqual(['Node10', 'Node2', 'Node1', 'Node20'])
    await select('名称')
    expect(names()).toEqual(['Node1', 'Node2', 'Node10', 'Node20'])
    toggle('降序')
    expect(names()).toEqual(['Node20', 'Node10', 'Node2', 'Node1'])
    const search = sidebar().getByRole('textbox')
    fireEvent.change(search, { target: { value: 'node2' } })
    await select('最近连接')
    expect(search).toHaveValue('node2')
    expect(names()).toEqual(['Node2', 'Node20'])
    fireEvent.change(search, { target: { value: '' } })
    expect(names()).toEqual(['Node1', 'Node10', 'Node2', 'Node20'])
    toggle('升序')
    expect(names()).toEqual(['Node10', 'Node1', 'Node2', 'Node20'])
    first.unmount()
    start()
    await sidebar().findByRole('region', { name: 'Node10' })
    expect(names()).toEqual(['Node10', 'Node1', 'Node2', 'Node20'])
    toggle('降序')
    expect(names()).toEqual(['Node1', 'Node10', 'Node2', 'Node20'])
    await select('默认顺序')
    toggle('降序')
    expect(names()).toEqual(['Node20', 'Node1', 'Node2', 'Node10'])
    toggle('升序')
    expect(names()).toEqual(['Node10', 'Node2', 'Node1', 'Node20'])
  } finally {
    localStorage.removeItem(key)
  }
})

test('旧会话按配置定位被控端连接，明确指定其他主机时不能借用本机配置', async () => {
  const inventory = {
    localHostId: 'local',
    hosts: [{ id: 'local', name: 'Local', connections: [{ id: 'ssh', name: 'deploy', kind: 'ssh', available: true }] }],
    sessions: [
      { id: 'legacy', profileId: 'ssh', kind: 'ssh', state: 'connected' },
      { id: 'missing', hostId: 'removed', profileId: 'ssh', name: 'other', kind: 'ssh', state: 'connected' },
    ],
  }
  const bridge = {
    connection: async () => ({ ok: true, value: { id: 'connection', state: 'connected', scope: { generation: '1' } } }),
    request: async () => ({ ok: true, value: { inventory } }),
    subscribe: () => () => {},
    localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  showSessions()
  const sidebar = within(screen.getByRole('complementary'))
  const local = await sidebar.findByRole('button', { name: 'deploy' })
  expect(local).toHaveTextContent('被控端连接')
  expect(sidebar.getByRole('button', { name: 'other' })).not.toHaveTextContent('被控端连接')
  fireEvent.change(sidebar.getByRole('textbox'), { target: { value: '被控端连接' } })
  expect(sidebar.queryByRole('button', { name: 'other' })).toBeNull()
  expect(local).toBeVisible()
})

test.each(['darwin', 'win32', 'linux', undefined])('独立远控窗口按平台展示窗口按钮并按顶栏高度避让通知（%s）', async platform => {
  await changeLanguage('zh-CN')
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const bridge = {
    windowControls: platform && {
      isMaximized: async () => ({ ok: true, value: false }),
      onMaximizeState: () => () => {},
    },
    connection: async () => ({ ok: true, value: connection }),
    request: async () => ({ ok: true, value: { inventory: {} } }),
    subscribe: () => () => {},
    localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  const getBounds = HTMLElement.prototype.getBoundingClientRect
  let height = 56
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'HEADER' ? new DOMRect(0, 0, 860, height) : getBounds.call(this)
  })
  const callbacks = new Map<Element, () => void>()
  vi.stubGlobal('ResizeObserver', class {
    private element?: Element
    constructor(private readonly update: () => void) {}
    observe(element: Element) { this.element = element; callbacks.set(element, this.update) }
    unobserve(element: Element) { callbacks.delete(element) }
    disconnect() { if (this.element) this.unobserve(this.element) }
  })

  try {
    const view = render(<RemoteWorkbench bridge={bridge} bootstrap={{ platform, generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
    await screen.findByRole('heading', { name: '远程工作台' })
    const header = screen.getByRole('button', { name: '连接详情' }).closest('header')!
    const custom = platform === 'win32' || platform === 'linux'
    expect(header.dataset.windowChrome).toBe(custom ? 'custom' : platform === 'darwin' ? 'macos' : undefined)
    expect(Boolean(within(header).queryByRole('group', { name: '窗口控制' }))).toBe(custom)
    const heightProperty = '--notification-header-height'
    expect(document.body.dataset.termousRemoteSurface).toBe('true')
    expect(document.body.style.getPropertyValue(heightProperty)).toBe('56px')
    height = 72
    act(() => callbacks.get(header)?.())
    expect(document.body.style.getPropertyValue(heightProperty)).toBe('72px')
    view.unmount()
    expect(callbacks.has(header)).toBe(false)
    expect(document.body.style.getPropertyValue(heightProperty)).toBe('')
    expect(document.body.dataset.termousRemoteSurface).toBeUndefined()
  } finally {
    bounds.mockRestore()
    vi.unstubAllGlobals()
  }
})

test.each([[false, true], [true, false]])('端口转发入口同时要求协议协商和转发授权（%s、%s）', async (negotiated, enabled) => {
  await changeLanguage('zh-CN')
  const connection = {
    id: 'connection', state: 'connected', scope: { generation: '1' },
    capabilities: negotiated ? ['forwarding-management-v1'] : [],
  } as RemoteConnection
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue({
    ok: true, value: { inventory: { forwardingEnabled: enabled } },
  })
  const bridge = {
    connection: async () => ({ ok: true, value: connection }), request,
    subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} renderAgent={() => null} />)
  await screen.findByRole('heading', { name: '远程工作台' })
  const entry = screen.getByRole('button', toolsButton)
  fireEvent.click(entry)
  expect(entry).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findByRole('menuitem', { name: 'AI 助手' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: '端口转发' })).not.toBeInTheDocument()
})

test.each(['accepted', 'dismissed', 'rejected'])('临时转发丢失响应后按原回执更新状态（%s）', async outcome => {
  await changeLanguage('zh-CN')
  const connection = {
    id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['forwarding-management-v1'],
  } as RemoteConnection
  type Reply = Awaited<ReturnType<RemoteWindowBridge['request']>>
  let finishReceipt!: (reply: Reply) => void
  const receipt = new Promise<Reply>(resolve => { finishReceipt = resolve })
  const submissions: Record<string, unknown>[] = []
  const lookups: string[] = []
  const request = vi.fn<RemoteWindowBridge['request']>(async (input): Promise<Reply> => {
    const forwarding = (input as { forwarding?: Record<string, unknown> }).forwarding
    if (!forwarding) return { ok: true, value: { inventory: { forwardingEnabled: true, revision: '1' } } }
    if (forwarding.startTemporary) {
      submissions.push(forwarding)
      return { ok: false, code: 'remote_request_cancelled', uncertain: true }
    }
    if (forwarding.receipt) {
      lookups.push((forwarding.receipt as { id: string }).id)
      return receipt
    }
    const sources = [{ id: 'source', hostName: 'SSH', name: 'deploy' }]
    return { ok: true, value: { forwarding: { page: { sources } } } }
  })
  const bridge = {
    connection: async () => ({ ok: true, value: connection }), request,
    subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  render(<ConfigProvider theme={{ token: { motion: false } }}><RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} /></ConfigProvider>)
  await openTool('端口转发')
  fireEvent.click(await screen.findByRole('button', { name: '新建临时转发' }))
  const dialog = within(await screen.findByRole('dialog', { name: '新建临时转发' }))
  await dialog.findByText('SSH · deploy')
  fireEvent.change(dialog.getByLabelText('监听端口'), { target: { value: '18431' } })
  fireEvent.change(dialog.getByLabelText('目标端口'), { target: { value: '8080' } })
  fireEvent.click(dialog.getByRole('button', { name: /^启\s*动$/ }))
  await waitFor(() => expect(lookups).toHaveLength(1))
  expect(submissions).toEqual([{
    operationId: lookups[0], startTemporary: {
      sshProfileId: 'source', mode: 'local', bindHost: '127.0.0.1',
      bindPort: 18431, targetHost: '127.0.0.1', targetPort: 8080,
    },
  }])
  if (outcome === 'dismissed') {
    const alert = within(screen.getByRole('main')).getByRole('alert')
    fireEvent.click(within(alert).getByRole('button'))
  }
  await act(async () => finishReceipt({
    ok: true, value: { forwarding: { receipt: { operationId: lookups[0], ...(outcome === 'rejected'
      ? { errorCode: 'forward_profile_changed' }
      : { kind: 'instances', resourceId: 'accepted' }) } } },
  }))
  expect(screen.getByRole('tab', { name: outcome === 'accepted' ? '任务' : '配置' })).toHaveAttribute('aria-selected', 'true')
  if (outcome === 'accepted') {
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '新建临时转发' })).not.toBeInTheDocument())
  } else {
    expect(screen.getByRole('dialog', { name: '新建临时转发' })).toBeVisible()
    if (outcome === 'rejected') expect(await dialog.findByText('转发配置已变化，请刷新后重新操作。')).toBeVisible()
  }
  expect(submissions).toHaveLength(1)
})

test('转发任务整行打开详情，独立重启操作留在列表，抽屉停止后立即更新', async () => {
  await changeLanguage('zh-CN')
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['forwarding-management-v1'] } as RemoteConnection
  const listed = { id: 'task', status: 'running', config: { name: '内网控制台', mode: 'local', bindPort: 8080, targetHost: 'service.internal', targetPort: 80 }, boundAddress: '127.0.0.1:8080' }
  let status = 'running'
  let reads = 0
  let restarts = 0
  const request = vi.fn<RemoteWindowBridge['request']>(async (input): ReturnType<RemoteWindowBridge['request']> => {
    const { forwarding } = input as { forwarding?: { operationId: string; list?: { kind: string }; get?: { id: string }; restart?: { id: string }; stop?: { id: string } } }
    if (!forwarding) return { ok: true, value: { inventory: { forwardingEnabled: true, revision: '1' } } }
    if (forwarding.get) {
      reads++
      return { ok: true, value: { forwarding: { instance: { ...listed, status, boundAddress: '127.0.0.1:8081', activeConnections: 4, totalConnections: '19' } } } }
    }
    if (forwarding.restart?.id === listed.id) {
      restarts++
      return { ok: true, value: { forwarding: { receipt: { operationId: forwarding.operationId } } } }
    }
    if (forwarding.stop?.id === listed.id) {
      status = 'stopped'
      return { ok: true, value: { forwarding: { receipt: { operationId: forwarding.operationId } } } }
    }
    return { ok: true, value: { forwarding: { page: { instances: forwarding.list?.kind === 'instances' ? [listed] : [] } } } }
  })
  const bridge = {
    connection: async () => ({ ok: true, value: connection }), request,
    subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  render(<ConfigProvider theme={{ token: { motion: false } }}><RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} /></ConfigProvider>)
  await openTool('端口转发')
  fireEvent.click(screen.getByRole('tab', { name: '任务' }))
  const trigger = await screen.findByRole('button', { name: '转发详情 · 内网控制台' })
  const restart = screen.getByRole('button', { name: '重启转发' })
  expect(trigger).not.toContainElement(restart)
  fireEvent.click(restart)
  await waitFor(() => expect(restarts).toBe(1))
  expect(screen.queryByRole('dialog', { name: '转发详情' })).not.toBeInTheDocument()

  trigger.focus()
  fireEvent.click(within(trigger).getByText('127.0.0.1:8080'))
  const drawer = within(await screen.findByRole('dialog', { name: '转发详情' }))
  expect(await drawer.findByText('127.0.0.1:8081')).toBeVisible()
  expect(drawer.getByRole('button', { name: '点击复制 127.0.0.1:8081' })).toBeVisible()
  expect(drawer.getByText('当前连接')).toBeVisible()
  expect(drawer.getByText('累计连接')).toBeVisible()
  expect(drawer.getByText('19')).toBeVisible()
  fireEvent.click(drawer.getByRole('button', { name: '停止转发' }))
  expect(await drawer.findByText('已停止')).toBeVisible()
  expect(drawer.getByRole('button', { name: '停止转发' })).toBeDisabled()
  expect(drawer.getByRole('heading', { name: '内网控制台' })).toHaveFocus()
  expect(reads).toBeGreaterThanOrEqual(2)
  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(trigger).toHaveFocus())
})

test('转发重启预读阻止并发写入，撤权时清理详情并丢弃迟到的预读', async () => {
  await changeLanguage('zh-CN')
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['forwarding-management-v1'] } as RemoteConnection
  const task = { id: 'task', profileId: 'saved', status: 'running', config: { name: '内网控制台', mode: 'local', bindPort: 8080 } }
  type Reply = Awaited<ReturnType<RemoteWindowBridge['request']>>
  let receive!: Parameters<RemoteWindowBridge['subscribe']>[0]
  let finishPreflight!: (reply: Reply) => void
  let finishInventory!: (reply: Reply) => void
  const preflight = new Promise<Reply>(resolve => { finishPreflight = resolve })
  const inventory = new Promise<Reply>(resolve => { finishInventory = resolve })
  const writes = vi.fn()
  const localTransfers = vi.fn(async () => ({ ok: true, value: [] }))
  let revoking = false
  const request = vi.fn<RemoteWindowBridge['request']>(async (input): Promise<Reply> => {
    const { forwarding } = input as { forwarding?: { list?: { kind: string }; get?: { kind: string }; restart?: unknown; stop?: unknown } }
    if (!forwarding) return revoking ? inventory : { ok: true, value: { inventory: { forwardingEnabled: true, revision: '1' } } }
    if (forwarding.get?.kind === 'profiles') return preflight
    if (forwarding.get?.kind === 'instances') return { ok: true, value: { forwarding: { instance: task } } }
    if (forwarding.restart || forwarding.stop) writes(forwarding)
    return { ok: true, value: { forwarding: { page: { instances: forwarding.list?.kind === 'instances' ? [task] : [] } } } }
  })
  const bridge = {
    connection: async () => ({ ok: true, value: connection }), request, consume: () => {}, localTransfers,
    subscribe: (callback: typeof receive) => { receive = callback; return () => {} },
  } as unknown as RemoteWindowBridge
  render(<ConfigProvider theme={{ token: { motion: false } }}><RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} /></ConfigProvider>)
  await openTool('端口转发')
  fireEvent.click(screen.getByRole('tab', { name: '任务' }))
  fireEvent.click(await screen.findByRole('button', { name: '转发详情 · 内网控制台' }))
  const drawer = within(await screen.findByRole('dialog', { name: '转发详情' }))
  fireEvent.click(drawer.getByRole('button', { name: '重启转发' }))
  expect(request).toHaveBeenCalledWith({ forwarding: { get: { kind: 'profiles', id: 'saved' } } }, connection.id)
  expect(drawer.getByRole('button', { name: '停止转发' })).toBeDisabled()

  revoking = true
  await act(async () => receive(1, toBinary(EnvelopeSchema, create(EnvelopeSchema, {
    connectionId: connection.id, generation: 1n, payload: { case: 'event', value: { type: 'forwarding_access_changed' } },
  }))))
  expect(screen.queryByRole('dialog', { name: '转发详情' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '转发详情 · 内网控制台' })).not.toBeInTheDocument()
  await act(async () => finishPreflight({ ok: true, value: { forwarding: { profile: { id: 'saved', version: 'version' } } } }))
  expect(writes).not.toHaveBeenCalled()
  await act(async () => finishInventory({ ok: true, value: { inventory: { forwardingEnabled: false, revision: '2' } } }))
  expect(await screen.findByRole('heading', { name: '远程工作台' })).toBeVisible()
  expect(localTransfers).toHaveBeenCalledTimes(1)
})

test('连接详情和桌面活动只跟随当前会话，忽略旧连接和隐藏桌面', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue({ ok: true, value: { inventory: { sessions: [
    { id: 'ssh', name: 'Existing SSH', kind: 'ssh', generation: '1', state: 'connected' },
    { id: 'desktop', name: 'Existing RDP', kind: 'desktop', generation: '1', state: 'streaming' },
  ] } } })
  const reportDesktopActivity = vi.fn()
  const bridge = { connection: async () => ({ ok: true, value: connection }), request, reportDesktopActivity,
    subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<ConfigProvider theme={{ token: { motion: false } }}><RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} /></ConfigProvider>)
  showSessions()
  fireEvent.click(await screen.findByRole('button', { name: 'Existing RDP' }))
  act(() => mediaFixture.changed?.('desktop', { connectionId: 'old', title: '旧连接桌面', transport: 'h264', phase: 'viewing' }))
  fireEvent.click(screen.getByRole('button', { name: '连接详情' }))
  await waitFor(() => expect(screen.getByText('控制连接')).toBeVisible())
  expect(screen.queryByText('旧连接桌面')).not.toBeInTheDocument()
  expect(reportDesktopActivity).toHaveBeenLastCalledWith('connection', '1', { viewing: false, controlling: false })

  act(() => mediaFixture.changed?.('desktop', { connectionId: 'connection', title: '当前桌面', transport: 'h264', phase: 'viewing', controlling: true }))
  expect(await screen.findByText('当前桌面')).toBeVisible()
  expect(reportDesktopActivity).toHaveBeenLastCalledWith('connection', '1', { viewing: true, controlling: true })
  fireEvent.click(screen.getByRole('button', { name: 'Existing SSH' }))
  expect(screen.queryByText('当前桌面')).not.toBeInTheDocument()
  expect(reportDesktopActivity).toHaveBeenLastCalledWith('connection', '1', { viewing: false, controlling: false })
})

test.each(['reconnect', 'permission'])('设备桌面失去原目标后不因 %s 自动改看首屏', async mode => {
  const initial = { id: 'first', state: 'connected', scope: { generation: '1' }, capabilities: ['host-desktop-v1'] } as RemoteConnection
  let connection = initial
  const ended = vi.fn()
  const sources = vi.fn(() => ({ ok: true, value: { desktop: { sources: [] } } }))
  const bridge = {
    connection: async () => ({ ok: true, value: connection }),
    reconnect: async () => ({ ok: true, value: connection }),
    onConnectionEnded: (listener: (id: string) => void) => { ended.mockImplementation(listener); return () => {} },
    request: async (request: { desktop?: unknown }) => request.desktop ? sources() : { ok: true, value: { inventory: {} } },
    subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  vi.useFakeTimers()
  const view = render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const enter = async () => {
    fireEvent.click(screen.getByRole('button', toolsButton))
    fireEvent.click(screen.getByRole('menuitem', { name: '设备桌面' }))
    await act(async () => {})
  }
  try {
    await act(async () => {})
    expect(sources).not.toHaveBeenCalled()
    await enter()
    expect(sources).toHaveBeenCalledOnce()
    if (mode === 'reconnect') {
      act(() => ended('first'))
      connection = { ...initial, id: 'next' }
      fireEvent.click(screen.getAllByRole('button', { name: '重新连接' })[0]!)
      await act(async () => {})
    } else {
      connection = { ...initial, capabilities: [] }
      await act(() => vi.advanceTimersByTimeAsync(2000))
      connection = initial
      await act(() => vi.advanceTimersByTimeAsync(2000))
    }
    expect(sources).toHaveBeenCalledOnce()
    await enter()
    expect(sources).toHaveBeenCalledTimes(2)
  } finally { view.unmount(); vi.useRealTimers() }
})

test.each(['自然断线', '取消断开', '确认断开'])('观看时仅重挂同一代次桌面，重复结束事件不再发起准入（%s）', async mode => {
  const connection = (id: string) => ({ id, state: 'connected', capabilities: ['desktop-resume-v1'], scope: { generation: '1' } }) as RemoteConnection
  const ended = vi.fn()
  const reconnect = vi.fn(async () => ({ ok: true, value: connection('next') }))
  const preserveForResume = vi.fn()
  let finish!: (result: Awaited<ReturnType<RemoteWindowBridge['disconnect']>>) => void
  const bridge = {
    disconnect: () => new Promise(resolve => { finish = resolve }),
    onConnectionEnded: (listener: (id: string) => void) => { ended.mockImplementation(listener); return () => {} },
    connection: async () => ({ ok: true, value: connection('first') }),
    request: async () => ({ ok: true, value: { inventory: { sessions: [
      { id: 'desktop', name: 'Existing RDP', kind: 'desktop', engine: 'rdp', generation: '3', state: 'streaming' },
    ] } } }),
    reconnect, subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  showSessions()
  fireEvent.click(await screen.findByRole('button', { name: 'Existing RDP' }))
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('first:desktop'))
  const resumeIntent = { attachmentId: 'a', sessionId: 'desktop', generation: 3n, protocol: 'rdp', deadline: performance.now() + 40_000 }
  Object.assign(mediaFixture.client!, { activeDesktop: { preserveForResume, resumeIntent } })
  if (mode !== '自然断线') fireEvent.click(screen.getByRole('button', { name: '断开连接' }))
  act(() => { ended('first'); ended('first') })
  if (mode !== '自然断线') {
    expect(reconnect).not.toHaveBeenCalled()
    await act(async () => finish({ ok: true, value: mode === '确认断开' }))
    if (mode === '确认断开') {
      act(() => ended('first'))
      expect(reconnect).not.toHaveBeenCalled()
      expect(preserveForResume).not.toHaveBeenCalled()
      expect(screen.queryByTestId('session')).toBeNull()
      return
    }
  }
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('next:desktop'))
  expect(reconnect).toHaveBeenCalledTimes(1)
  expect(reconnect).toHaveBeenCalledWith({ connectionId: 'first', attachmentId: 'a', remainingMs: expect.any(Number) })
  expect(preserveForResume).toHaveBeenCalledTimes(1)
  expect(mediaFixture.client?.pendingDesktop).toBe(resumeIntent)
})

test.each([true, false, undefined])('AI 入口不依赖本机配置或清单权限标记（%s），首次点击才装配工作区', async agentEnabled => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const bridge: RemoteWindowBridge = {
    agentUpload: vi.fn(), agentDownload: vi.fn(), bootstrap: vi.fn(), reconnect: vi.fn(),
    connection: vi.fn(async () => ({ ok: true as const, value: connection })),
    request: vi.fn(async () => ({ ok: true as const, value: { inventory: { ...(agentEnabled === undefined ? {} : { agentEnabled }), sessions: [] } } })),
    subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }),
    localTransferAction: vi.fn(), selectTransfer: vi.fn(), send: vi.fn(), consume: vi.fn(),
    disconnect: vi.fn(), close: vi.fn(), onAppearance: () => () => {},
  }
  const renderAgent = vi.fn(() => <div>被控端 AI 工作区</div>)
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} renderAgent={renderAgent} />)
  expect(renderAgent).not.toHaveBeenCalled()
  await openTool('AI 助手')
  expect(screen.getByRole('button', { name: '功能 · AI 助手' })).toBeVisible()
  expect(screen.getByText('被控端 AI 工作区')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '刷新' }))
  await waitFor(() => expect(bridge.request).toHaveBeenCalledTimes(2))
  expect(screen.getByText('被控端 AI 工作区')).toBeVisible()
  expect(bridge.connection).toHaveBeenCalledTimes(1)
})

test('断开后在同一窗口重连，保留选中会话且旧回调不能关闭新连接', async () => {
  let id = 'first'
  const connection = () => ({ id, state: 'connected', scope: { generation: '1' }, stats: { path: 'direct', protocol: 'udp', rtt_ms: 1 } }) as RemoteConnection
  const stopped: (() => void)[] = []
  let finish!: () => void
  const gate = new Promise<void>(resolve => { finish = resolve })
  const reconnect = vi.fn(async () => { await gate; id = 'second'; return { ok: true as const, value: connection() } })
  const request = vi.fn(async () => ({ ok: true as const, value: { inventory: { sessions: [{ id: 'ssh', name: 'Existing SSH', kind: 'ssh', generation: '1', state: 'connected' }] } } }))
  const bridge: RemoteWindowBridge = {
    agentUpload: vi.fn(), agentDownload: vi.fn(),
    bootstrap: vi.fn(), connection: async () => ({ ok: true, value: connection() }), reconnect, request,
    subscribe: (_frames, closed) => { stopped.push(closed); return () => {} },
    localTransfers: async () => ({ ok: true, value: [] }),
    localTransferAction: vi.fn(), selectTransfer: vi.fn(), send: vi.fn(), consume: vi.fn(),
    disconnect: vi.fn(), close: vi.fn(), onAppearance: () => () => {},
  }
  const view = render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  showSessions()
  await screen.findByRole('button', { name: 'Existing SSH' })
  fireEvent.click(screen.getByRole('button', { name: 'Existing SSH' }))
  expect(screen.getByTestId('session')).toHaveTextContent('first:ssh')
  let rejectOld!: (error: Error) => void
  request.mockImplementationOnce(() => new Promise((_, reject) => { rejectOld = reject }))
  fireEvent.click(screen.getByRole('button', { name: '刷新' }))
  act(() => stopped[0]!())
  const retry = screen.getAllByRole('button', { name: '重新连接' })[0]!
  fireEvent.click(retry)
  fireEvent.click(retry)
  await waitFor(() => expect(reconnect).toHaveBeenCalledTimes(1))
  await act(async () => { finish() })
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('second:ssh'))
  act(() => stopped[0]!())
  await act(async () => { rejectOld(new Error('旧连接读取失败')) })
  expect(screen.getByTestId('session')).toHaveTextContent('second:ssh')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(request.mock.calls.every(args => JSON.stringify(args).includes('inventory'))).toBe(true)
  view.unmount()
})

test('自动化草稿离开编辑器后仍保护关窗和刷新，保存后解除', async () => {
  await changeLanguage('zh-CN')
  const setWorkflowDirty = vi.fn()
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['desktop_automation_v1'] }
  const bridge = {
    connection: async () => ({ ok: true, value: connection }), subscribe: () => () => {},
    request: async () => ({ ok: true, value: { inventory: { revision: '1', automation: 'manage' } } }),
    localTransfers: async () => ({ ok: true, value: [] }),
    disconnectPrompt: { setWorkflowDirty },
  } as unknown as RemoteWindowBridge
  const canReload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  await openTool('桌面自动化')
  expect(canReload()).toBe(true)
  fireEvent.click(screen.getByText('修改流程'))
  fireEvent.click(screen.getByRole('button', { name: '概览' }))
  expect(screen.queryByText('修改流程')).toBeNull()
  expect(setWorkflowDirty).toHaveBeenLastCalledWith(true)
  expect(canReload()).toBe(false)
  await openTool('桌面自动化')
  fireEvent.click(screen.getByText('保存流程'))
  expect(setWorkflowDirty).toHaveBeenLastCalledWith(false)
  expect(canReload()).toBe(true)
})

test('自动化连接恢复期间只显示加载状态，恢复时重新检查能力', async () => {
  await changeLanguage('zh-CN')
  const initial = { id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['desktop_automation_v1'] } as RemoteConnection
  let connection = initial
  const bridge = {
    connection: async () => ({ ok: true, value: connection }), subscribe: () => () => {},
    request: async () => ({ ok: true, value: { inventory: { revision: '1', automation: 'manage' } } }),
    localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  vi.useFakeTimers()
  const view = render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const poll = () => act(() => vi.advanceTimersByTimeAsync(2000))
  try {
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', toolsButton))
    fireEvent.click(screen.getByRole('menuitem', { name: '桌面自动化' }))
    expect(screen.getByText('修改流程')).toBeVisible()
    connection = { ...initial, state: 'recovering', capabilities: undefined }
    await poll()
    expect(screen.getByText('正在加载桌面自动化')).toBeVisible()
    expect(screen.queryByText('修改流程')).toBeNull()
    connection = initial
    await poll()
    expect(screen.getByText('修改流程')).toBeVisible()
    expect(screen.queryByText('正在加载桌面自动化')).toBeNull()
    connection = { ...initial, capabilities: [] }
    await poll()
    expect(screen.queryByText('修改流程')).toBeNull()
    expect(screen.queryByText('正在加载桌面自动化')).toBeNull()
  } finally { view.unmount(); vi.useRealTimers() }
})

test.each(['disconnected', 'new-generation', 'capability-removed'])('同一连接恢复保留编程草稿，%s 后卸载', async ending => {
  const initial = { id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['coding_management_v1'] } as RemoteConnection
  let connection = initial
  const bridge = {
    connection: async () => ({ ok: true, value: connection }), subscribe: () => () => {},
    request: async () => ({ ok: true, value: { inventory: { sessions: [] } } }), localTransfers: async () => ({ ok: true, value: [] }),
  } as unknown as RemoteWindowBridge
  vi.useFakeTimers()
  const view = render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const poll = () => act(() => vi.advanceTimersByTimeAsync(2000))
  try {
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', toolsButton))
    fireEvent.click(screen.getByRole('menuitem', { name: '编程智能体' }))
    const input = screen.getByRole('textbox', { name: '工作区草稿' })
    fireEvent.change(input, { target: { value: '尚未发送' } })
    connection = { ...initial, state: 'recovering', capabilities: undefined }
    await poll()
    expect(input).toHaveValue('尚未发送')
    expect(input.closest('main')).toHaveAttribute('inert')
    connection = initial
    await poll()
    expect(screen.getByRole('textbox', { name: '工作区草稿' })).toBe(input)
    expect(input.closest('main')).not.toHaveAttribute('inert')
    connection = ending === 'new-generation' ? { ...initial, scope: { ...initial.scope, generation: '2' } }
      : ending === 'capability-removed' ? { ...initial, capabilities: [] } : { ...initial, state: 'disconnected' }
    await poll()
    expect(input).not.toBeInTheDocument()
  } finally { view.unmount(); vi.useRealTimers() }
})

test('首次清单读取失败不误判断连，原地刷新即可恢复', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValueOnce({ ok: false, code: 'remote_invalid' })
    .mockResolvedValue({ ok: true, value: { inventory: { sessions: [{ id: 'ssh', name: 'Existing SSH', kind: 'ssh', generation: '1', state: 'connected' }] } } })
  const bridge = { connection: async () => ({ ok: true, value: connection }), request, subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  await screen.findByRole('alert')
  expect(screen.getByRole('heading', { name: '资源加载失败' })).toBeVisible()
  expect(screen.getByRole('button', { name: '重新连接' })).toBeDisabled()
  fireEvent.click(screen.getAllByRole('button', { name: '刷新' })[0]!)
  showSessions()
  expect(await screen.findByRole('button', { name: 'Existing SSH' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each([true, false])('较早清单读取的迟到结果不能覆盖较新的清单或提示（失败：%s）', async fail => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const inventory = (name: string) => ({ ok: true as const, value: { inventory: { sessions: [{ id: 'ssh', name, kind: 'ssh', generation: '1', state: 'connected' }] } } })
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue(inventory('初始会话'))
  const bridge = { connection: async () => ({ ok: true, value: connection }), request, subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  showSessions()
  await screen.findByRole('button', { name: '初始会话' })
  let finish!: (value: Awaited<ReturnType<RemoteWindowBridge['request']>>) => void
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: '刷新' }))
  request.mockResolvedValue(inventory('最新会话'))
  fireEvent.click(screen.getByRole('button', { name: '刷新' }))
  await screen.findByRole('button', { name: '最新会话' })
  await act(async () => finish(fail ? { ok: false, code: 'remote_invalid' } : inventory('过期会话')))
  expect(screen.getByRole('button', { name: '最新会话' })).toBeVisible()
  expect(screen.queryByText('过期会话')).not.toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(3)
})

test.each([true, false])('重连后旧创建及断开回执不能覆盖新连接的状态（断开成功：%s）', async disconnected => {
  let id = 'first'
  const connection = () => ({ id, state: 'connected', scope: { generation: '1' } }) as RemoteConnection
  const stopped: (() => void)[] = []
  const inventory = { hosts: [{ id: 'host', name: '主机', connections: [{ id: 'profile', name: '配置', kind: 'ssh', engine: 'ssh', available: true }] }], sessions: [{ id: 'ssh', name: '已有会话', kind: 'ssh', generation: '1', state: 'connected' }] }
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue({ ok: true, value: { inventory } })
  let finishDisconnect!: (value: Awaited<ReturnType<RemoteWindowBridge['disconnect']>>) => void
  const bridge = {
    connection: async () => ({ ok: true, value: connection() }),
    reconnect: async () => { id = 'second'; return { ok: true, value: connection() } },
    request, subscribe: (_frames: unknown, closed: () => void) => { stopped.push(closed); return () => {} },
    localTransfers: async () => ({ ok: true, value: [] }),
    disconnect: () => new Promise(resolve => { finishDisconnect = resolve }),
  } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  showSessions()
  fireEvent.click(await screen.findByRole('button', { name: '已有会话' }))
  fireEvent.click(screen.getByRole('tab', { name: '主机' }))
  let finishOld!: (value: Awaited<ReturnType<RemoteWindowBridge['request']>>) => void
  request.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
  fireEvent.click(screen.getByRole('button', { name: '打开终端 · 主机 · 配置' }))
  fireEvent.click(screen.getByRole('button', { name: '断开连接' }))
  act(() => stopped[0]!())
  fireEvent.click(screen.getAllByRole('button', { name: '重新连接' })[0]!)
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('second:ssh'))
  const create = screen.getByRole('button', { name: '打开终端 · 主机 · 配置' })
  expect(create).toBeEnabled()
  let finishNew!: (value: Awaited<ReturnType<RemoteWindowBridge['request']>>) => void
  request.mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve }))
  fireEvent.click(create)
  expect(create).toBeDisabled()
  await act(async () => {
    finishOld({ ok: true, value: { session: { id: 'old', kind: 'ssh', generation: '1' } } })
    finishDisconnect(disconnected ? { ok: true, value: true } : { ok: false, code: 'remote_signaling_unavailable' })
  })
  expect(create).toBeDisabled()
  expect(screen.getByTestId('session')).toHaveTextContent('second:ssh')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await act(async () => finishNew({ ok: true, value: { session: { id: 'new', kind: 'ssh', generation: '1' } } }))
  await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('second:new'))
  expect(create).toBeEnabled()
})

test.each(['initial', 'poll', 'error'])('授权过期后停止读取资源，保留断开原因（%s）', async mode => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const read = vi.fn<RemoteWindowBridge['connection']>()
  if (mode !== 'initial') read.mockResolvedValueOnce({ ok: true, value: connection })
  read.mockResolvedValue(mode === 'error' ? { ok: false, code: 'remote_lease_expired' } :
    { ok: true, value: { ...connection, state: 'permission_expired' } })
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue({ ok: true, value: { inventory: {} } })
  const stop = vi.fn()
  const bridge = { connection: read, request, subscribe: () => stop, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  vi.useFakeTimers()
  const page = render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  try {
    await act(() => vi.advanceTimersByTimeAsync(8000))
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('heading', { name: '已断开' })).toBeVisible()
    expect(main.getByRole('alert')).toHaveTextContent('远程连接授权已失效')
    expect(main.getByRole('button', { name: '重新连接' })).toBeEnabled()
    expect(read).toHaveBeenCalledTimes(mode === 'initial' ? 1 : 2)
    expect(request).toHaveBeenCalledTimes(mode === 'initial' ? 0 : 1)
    expect(stop).toHaveBeenCalledTimes(mode === 'initial' ? 0 : 1)
  } finally { page.unmount(); vi.useRealTimers() }
})

test('连接失败在中央呈现原因，重连成功后清除失败状态', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const reconnect = vi.fn<RemoteWindowBridge['reconnect']>().mockResolvedValue({ ok: true, value: connection })
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue({ ok: true, value: { inventory: { sessions: [] } } })
  const bridge = { connection: async () => ({ ok: false, code: 'remote_signaling_unavailable' }), reconnect, request, subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const main = screen.getByRole('main')
  expect(await within(main).findByRole('heading', { name: '连接未成功' })).toBeVisible()
  expect(within(main).getByRole('alert')).toHaveTextContent('远控服务不可达')
  fireEvent.click(within(main).getByText('连接详情'))
  expect(within(main).getByText('remote_signaling_unavailable')).toBeVisible()
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(within(main).getByRole('button', { name: '重新连接' }))
  expect(await screen.findByRole('heading', { name: '远程工作台' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(reconnect).toHaveBeenCalledTimes(1)
})

test('已加载清单刷新失败时保留会话，提示内重试恢复后撤回提示', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const value = { inventory: { sessions: [{ id: 'ssh', name: 'Existing SSH', kind: 'ssh', generation: '1', state: 'connected' }] } }
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValueOnce({ ok: true, value }).mockResolvedValueOnce({ ok: false, code: 'remote_invalid' }).mockResolvedValue({ ok: true, value })
  const bridge = { connection: async () => ({ ok: true, value: connection }), request, subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  showSessions()
  await screen.findByRole('button', { name: 'Existing SSH' })
  fireEvent.click(screen.getByRole('button', { name: '刷新' }))
  const feedback = await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: 'Existing SSH' })).toBeEnabled()
  expect(screen.getByRole('button', { name: '重新连接' })).toBeDisabled()
  fireEvent.click(within(feedback).getByRole('button', { name: '刷新' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  expect(request).toHaveBeenCalledTimes(3)
  expect(screen.getByRole('button', { name: 'Existing SSH' })).toBeEnabled()
})

test('操作结果未确认以可关闭提示呈现，刷新成功不抹掉结果，也不自动重放操作', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const disconnect = vi.fn<RemoteWindowBridge['disconnect']>().mockResolvedValue({ ok: false, code: 'remote_operation_uncertain', uncertain: true })
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue({ ok: true, value: { inventory: { sessions: [] } } })
  const bridge = { connection: async () => ({ ok: true, value: connection }), request, disconnect, subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const button = screen.getByRole('button', { name: '断开连接' })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
  const feedback = await screen.findByRole('alert')
  expect(feedback).toHaveTextContent('操作结果尚未确认')
  fireEvent.click(within(feedback).getByRole('button', { name: '刷新' }))
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  expect(feedback).toBeVisible()
  expect(screen.getByRole('heading', { name: '远程工作台' })).toBeVisible()
  fireEvent.click(within(feedback).getByRole('button', { name: '关闭' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(disconnect).toHaveBeenCalledTimes(1)
})

test('概览继续会话与关闭视图只影响本地视图，不创建或结束远端会话', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const request = vi.fn<RemoteWindowBridge['request']>().mockResolvedValue({ ok: true, value: { inventory: {
    sessions: [{ id: 'ssh', name: 'Existing SSH', kind: 'ssh', generation: '1', state: 'connected' }],
  } } })
  const bridge = { connection: async () => ({ ok: true, value: connection }), request, subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const resume = await screen.findByRole('button', { name: '查看会话 · Existing SSH' })
  await waitFor(() => expect(resume).toBeEnabled())
  fireEvent.click(resume)
  expect(screen.getByTestId('session')).toHaveTextContent('connection:ssh')
  fireEvent.click(screen.getByRole('button', { name: '概览' }))
  expect(screen.getByRole('heading', { name: '远程工作台' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '查看会话 · Existing SSH' }))
  fireEvent.click(screen.getByRole('button', { name: '关闭视图' }))
  expect(screen.getByRole('heading', { name: '远程工作台' })).toBeVisible()
  showSessions()
  expect(screen.getByRole('button', { name: 'Existing SSH' })).toBeEnabled()
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0]?.[0]).toHaveProperty('inventory')
})

test('主机和会话各自保留筛选，概览的全部会话打开对应页签', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' } } as RemoteConnection
  const inventory = {
    hosts: [{ id: 'gateway', name: '开发网关', connections: [{ id: 'profile', name: 'deploy', kind: 'ssh', available: true }] }],
    sessions: Array.from({ length: 5 }, (_, index) => ({ id: `ssh-${index}`, name: `部署会话 ${index}`, kind: 'ssh', state: 'connected' })),
  }
  const bridge = { connection: async () => ({ ok: true, value: connection }), request: async () => ({ ok: true, value: { inventory } }),
    subscribe: () => () => {}, localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  const host = await screen.findByRole('button', { name: '开发网关' })
  fireEvent.click(host)
  fireEvent.change(screen.getByRole('textbox', { name: '搜索主机或连接' }), { target: { value: 'deploy' } })
  expect(host).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(screen.getByRole('button', { name: '查看全部会话' }))
  expect(screen.getByRole('tab', { name: '会话' })).toHaveAttribute('aria-selected', 'true')
  const sessionSearch = screen.getByRole('textbox', { name: '搜索会话' })
  expect(sessionSearch).toHaveValue('')
  fireEvent.change(sessionSearch, { target: { value: '部署会话 4' } })
  expect(await screen.findByRole('button', { name: '部署会话 4' })).toBeVisible()
  expect(screen.queryByRole('button', { name: '部署会话 0' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: '主机' }))
  const hostSearch = screen.getByRole('textbox', { name: '搜索主机或连接' })
  expect(hostSearch).toHaveValue('deploy')
  fireEvent.change(hostSearch, { target: { value: '' } })
  expect(host).toHaveAttribute('aria-expanded', 'false')
  showSessions()
  expect(sessionSearch).toHaveValue('部署会话 4')
  fireEvent.keyDown(sessionSearch, { key: 'Escape', isComposing: true })
  expect(sessionSearch).toHaveValue('部署会话 4')
  fireEvent.change(sessionSearch, { target: { value: '不存在' } })
  const sessionPane = within(screen.getByRole('tabpanel', { name: '会话' }))
  expect(sessionPane.getByText('未找到匹配的会话')).toBeVisible()
  fireEvent.click(sessionPane.getByRole('button', { name: '清除搜索' }))
  expect(sessionSearch).toHaveValue('')
  expect(sessionSearch).toHaveFocus()
  fireEvent.change(sessionSearch, { target: { value: '部署会话 4' } })
  fireEvent.keyDown(sessionSearch, { key: 'Escape' })
  expect(sessionSearch).toHaveValue('')
})

test('笔记入口按需加载，并在切回工作台时恢复页码和选中的笔记', async () => {
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['notes-v1'] } as RemoteConnection
  const request = vi.fn<RemoteWindowBridge['request']>(async (input): ReturnType<RemoteWindowBridge['request']> => {
    const { notes } = input as { notes?: { list?: { offset?: number }; read?: { id: string } } }
    if (notes?.read) {
      const document = JSON.stringify({ id: notes.read.id, title: 'Second page', body: 'Authorized note body' })
      return { ok: true, value: { notes: { chunk: { data: btoa(document), total: document.length, version: '1'.repeat(64) } } } }
    }
    if (notes?.list) {
      const offset = notes.list.offset ?? 0
      return { ok: true, value: { notes: { page: { items: [{ id: offset ? 'second' : 'first', title: offset ? 'Second page' : 'First page' }], nextOffset: offset ? 0 : 1 } } } }
    }
    return { ok: true, value: { inventory: { revision: '1' } } }
  })
  const bridge = { connection: async () => ({ ok: true, value: connection }), request, subscribe: () => () => {},
    localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  await screen.findByRole('heading', { name: '远程工作台' })
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0]?.[0]).toHaveProperty('inventory')

  await openTool('笔记')
  expect(screen.queryByRole('combobox', { name: '按标签筛选' })).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: '下一页' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Second page' }))
  expect(await screen.findByText('Authorized note body')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '概览' }))
  expect(screen.queryByText('Authorized note body')).not.toBeInTheDocument()

  const requestCount = request.mock.calls.length
  await openTool('笔记')
  expect(await screen.findByText('Authorized note body')).toBeVisible()
  expect(await screen.findByRole('button', { name: 'Second page' })).toHaveAttribute('aria-current', 'true')
  expect(request.mock.calls.slice(requestCount).map(([input]) => input)).toContainEqual({ notes: { read: { id: 'second' } } })
  expect(screen.getByText('第 2 页')).toBeVisible()
})

test('按需加载受控设备命令片段，仅在选中时读取正文，撤权即撤下正文', async () => {
  await changeLanguage('zh-CN')
  const connection = { id: 'connection', state: 'connected', scope: { generation: '1' }, capabilities: ['snippets-v1'] } as RemoteConnection
  let grant = 'read'
  let groups = [{ id: 'ops', name: '部署分组', version: '2026-12-05T01:00:00Z' }]
  let receive!: Parameters<RemoteWindowBridge['subscribe']>[0]
  const item = { id: 'snippet', name: '部署脚本', version: '2026-12-05T01:00:00Z' }
  const request = vi.fn<RemoteWindowBridge['request']>(async (input): ReturnType<RemoteWindowBridge['request']> => {
    const call = input as { snippets?: { list?: unknown; get?: unknown; listGroups?: unknown } }
    if (call.snippets?.list) return { ok: true, value: { snippets: { page: { items: [item] } } } }
    if (call.snippets?.get) return { ok: true, value: { snippets: { snippet: { ...item, command: 'printf fixture' } } } }
    if (call.snippets?.listGroups) return { ok: true, value: { snippets: { groupPage: { items: groups } } } }
    return { ok: true, value: { inventory: { snippetAccess: grant } } }
  })
  const bridge = { connection: async () => ({ ok: true, value: connection }), request: request,
    subscribe: (onData: typeof receive) => { receive = onData; return () => {} }, consume: () => {},
    localTransfers: async () => ({ ok: true, value: [] }) } as unknown as RemoteWindowBridge
  render(<RemoteWorkbench bridge={bridge} bootstrap={{ generation: '1', deviceId: 'host', deviceName: 'Desktop', language: 'zh-CN', theme: 'dark' }} />)
  await screen.findByRole('heading', { name: '远程工作台' })
  expect(request.mock.calls.map(([input]) => input)).toEqual([{ inventory: {} }])
  await openTool('命令片段')
  const main = screen.getByRole('main', { name: '远程控制' })
  const workspace = within(main).getByRole('region', { name: '命令片段' })
  expect(workspace.parentElement).toBe(main)
  expect(screen.queryByRole('button', { name: '新建命令片段' })).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: /部署脚本/ }))
  expect(await screen.findByText('printf fixture')).toBeVisible()
  expect(request.mock.calls.map(([input]) => input)).toContainEqual({ snippets: { get: { id: 'snippet' } } })

  fireEvent.click(screen.getByRole('button', { name: '概览' }))
  expect(workspace).toHaveAttribute('hidden')
  await openTool('命令片段')
  expect(workspace).toBeVisible()
  expect(within(workspace).getByRole('button', { name: '部署脚本' })).toHaveAttribute('aria-current', 'true')

  fireEvent.mouseDown(within(workspace).getByRole('combobox', { name: '分组' }))
  fireEvent.click(await screen.findByText('部署分组', { selector: '.ant-select-item-option-content span span' }))
  await waitFor(() => expect(request.mock.lastCall?.[0]).toEqual({ snippets: { list: { groupId: 'ops', limit: 30 } } }))
  groups = []
  await act(async () => receive(1, toBinary(EnvelopeSchema, create(EnvelopeSchema, {
    connectionId: 'connection', generation: 1n, payload: { case: 'event', value: { type: 'snippets_changed',
      value: { case: 'snippetChange', value: { revision: 1n } } } },
  }))))
  await waitFor(() => expect(request.mock.lastCall?.[0]).toEqual({ snippets: { list: { limit: 30 } } }))

  grant = ''
  await act(async () => receive(2, toBinary(EnvelopeSchema, create(EnvelopeSchema, {
    connectionId: 'connection', generation: 1n, payload: { case: 'event', value: { type: 'snippets_changed',
      value: { case: 'snippetChange', value: { revision: 2n, accessChanged: true } } } },
  }))))
  expect(screen.queryByText('printf fixture')).not.toBeInTheDocument()
  expect(await screen.findByRole('heading', { name: '远程工作台' })).toBeVisible()
})
