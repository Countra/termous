import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { create } from '@bufbuild/protobuf'
import { App } from 'antd'
import { useState } from 'react'
import { EventSchema, ResponseSchema, SessionSchema, StreamFrameSchema, type Response, type StreamFrame } from '@termous/remote-protocol'
import { afterEach, expect, test, vi } from 'vitest'
import { RemoteClient, RemoteError } from '#entities/remote-control'
import type { RemoteConnection } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { remoteCopy } from '../model/copy'
import { RemoteTerminal } from './RemoteTerminal'

const toolsWidthKey = 'termous.remote-workbench.terminal-tools-width.v1'
afterEach(() => localStorage.removeItem(toolsWidthKey))

test('只读 SSH 通过右侧工具栏切换系统信息与进程，不申请输入权', async () => {
  await changeLanguage('zh-CN')
  const copy = remoteCopy('zh-CN')
  const connection = { id: 'connection', scope: { controller_id: 'viewer', generation: '1' } } as RemoteConnection
  const client = new RemoteClient({} as ConstructorParameters<typeof RemoteClient>[0], connection)
  const calls: string[] = []
  vi.spyOn(client, 'request').mockImplementation(async input => {
    if (input.operation?.case === 'session') {
      const action = input.operation.value.action
      calls.push(action ?? '')
      if (action === 'attach') return create(ResponseSchema, { result: { case: 'attachment', value: { streamId: 'output' } } })
      if (action === 'control_status') return create(ResponseSchema, { result: { case: 'control', value: { ownerDeviceId: 'other', generation: 1n } } })
    }
    return create(ResponseSchema)
  })
  const session = create(SessionSchema, { id: 's', kind: 'ssh', generation: 1n, state: 'connected' })
  function Fixture() {
    const [host, setHost] = useState<HTMLDivElement | null>(null)
    const [toggle, setToggle] = useState<HTMLDivElement | null>(null)
    return <App><RemoteTerminal client={client} session={session} copy={copy} theme="dark"
      observation={{ system: <span>主机摘要</span>, processes: <span>进程列表</span> }}
      librarySlot={host && toggle ? { host, toggle, width: 960 } : undefined} /><div ref={setToggle} /><div ref={setHost} /></App>
  }
  const view = render(<Fixture />)
  expect(screen.queryByText('主机摘要')).toBeNull()
  const toggle = await screen.findByRole('button', { name: copy.showTerminalTools })
  const frame = document.getElementById(toggle.getAttribute('aria-controls')!)!
  expect(frame).toHaveAttribute('inert')
  expect(screen.queryByRole('button', { name: '系统信息' })).toBeNull()
  fireEvent.click(toggle)
  expect(screen.getByRole('button', { name: copy.hideTerminalTools })).toBe(toggle)
  await screen.findByText('主机摘要')
  fireEvent.click(await screen.findByRole('tab', { name: '进程' }))
  await screen.findByText('进程列表')
  expect(screen.queryByText('主机摘要')).toBeNull()
  fireEvent.keyDown(frame, { key: 'Escape' })
  expect(frame).toHaveAttribute('inert')
  await waitFor(() => expect(toggle).toHaveFocus())
  fireEvent.click(toggle)
  await screen.findByText('进程列表')
  expect(calls).not.toContain('control_acquire')
  view.unmount()
  client.dispose()
})

test('命令片段等待主机确认，输入权被收回会关闭待执行预览', async () => {
  await changeLanguage('zh-CN')
  const connection = { id: 'connection', scope: { controller_id: 'phone', generation: '1' } } as RemoteConnection
  const client = new RemoteClient({} as ConstructorParameters<typeof RemoteClient>[0], connection)
  const listeners = new Set<Parameters<typeof client.onEvent>[0]>()
  vi.spyOn(client, 'onEvent').mockImplementation(listener => { listeners.add(listener); return () => { listeners.delete(listener) } })
  let receive!: (frame: StreamFrame) => Promise<void> | void
  vi.spyOn(client, 'stream').mockImplementation((_, callback) => { receive = callback; return () => {} })
  const send = vi.spyOn(client, 'send').mockResolvedValue()
  const entry = { id: 'snippet', name: '构建脚本', description: '构建发布包', favorite: true, version: '2026-12-05T01:00:00Z' }
  const verify = vi.fn(async () => create(ResponseSchema, { result: { case: 'snippets', value: { result: { case: 'rendered', value: { text: 'printf fixture' } } } } }))
  const request = vi.spyOn(client, 'request').mockImplementation(async input => {
    if (input.operation?.case === 'session') {
      if (input.operation.value.action === 'attach') return create(ResponseSchema, { result: { case: 'attachment', value: { streamId: 'ssh-stream' } } })
      if (input.operation.value.action === 'control_status') return create(ResponseSchema,
        { result: { case: 'control', value: { ownerDeviceId: 'phone', generation: 2n } } })
    }
    if (input.operation?.case === 'snippets') {
      const action = input.operation.value.action?.case
      if (action === 'list') return create(ResponseSchema, { result: { case: 'snippets', value: { result: { case: 'page', value: { items: [entry] } } } } })
      if (action === 'listGroups') return create(ResponseSchema, { result: { case: 'snippets', value: { result: { case: 'groupPage', value: {} } } } })
      if (action === 'get') return create(ResponseSchema, { result: { case: 'snippets', value: { result: { case: 'snippet', value: { ...entry, command: 'printf fixture' } } } } })
      if (action === 'render') return verify()
    }
    return create(ResponseSchema)
  })
  const copy = remoteCopy('zh-CN')
  const session = create(SessionSchema, { id: 'session', generation: 1n })
  function Fixture({ width, available = true }: { width: number; available?: boolean }) {
    const [host, setHost] = useState<HTMLDivElement | null>(null)
    const [toggle, setToggle] = useState<HTMLDivElement | null>(null)
    return <App><RemoteTerminal client={client} session={session} copy={copy} theme="dark" snippetsAvailable={available}
      librarySlot={host && toggle ? { host, toggle, width } : undefined} /><div ref={setToggle} /><div ref={setHost} /></App>
  }
  const view = render(<Fixture width={960} />)
  await screen.findByRole('button', { name: copy.releaseControl })
  const toggle = screen.getByRole('button', { name: copy.showTerminalTools })
  const frame = document.getElementById(toggle.getAttribute('aria-controls')!)
  expect(toggle).toHaveTextContent(/^$/)
  expect(frame).toHaveAttribute('inert')
  expect(request.mock.calls.some(([input]) => input.operation?.case === 'snippets')).toBe(false)
  async function chooseSnippet() {
    fireEvent.click(screen.getByRole('button', { name: copy.showTerminalTools }))
    const row = await screen.findByRole('button', { name: '构建脚本' })
    expect(row).toHaveTextContent('构建发布包')
    expect(row).not.toHaveTextContent('printf fixture')
    fireEvent.click(row)
  }
  await chooseSnippet()
  const panel = () => screen.getByRole('complementary', { name: copy.terminalTools })
  const handle = within(panel()).getByRole('separator')
  expect(handle).toHaveAttribute('aria-valuenow', '344')
  fireEvent.keyDown(handle, { key: 'ArrowLeft' })
  expect(handle).toHaveAttribute('aria-valuenow', '368')
  expect(localStorage.getItem(toolsWidthKey)).toBe('368')
  view.rerender(<Fixture width={600} />)
  expect(panel()).toHaveAttribute('data-compact', 'true')
  expect(within(panel()).queryByRole('separator')).not.toBeInTheDocument()
  view.rerender(<Fixture width={960} />)
  expect(within(panel()).getByRole('separator')).toHaveAttribute('aria-valuenow', '368')
  fireEvent.click(await screen.findByRole('button', { name: '插入终端' }))
  await waitFor(() => expect(send).toHaveBeenCalledWith({
    streamId: 'ssh-stream', kind: 'terminal_snippet', snippetAction: 'insert', data: new TextEncoder().encode('printf fixture'), controlGeneration: 2n, sequence: 1n,
  }))
  expect(screen.queryByText('已发送到终端')).not.toBeInTheDocument()
  await act(async () => receive(create(StreamFrameSchema, { streamId: 'ssh-stream', kind: 'ack', controlGeneration: 2n, sequence: 1n })))
  expect(await screen.findByText('已发送到终端')).toBeInTheDocument()
  await chooseSnippet()
  verify.mockRejectedValueOnce(new RemoteError('remote_snippet_changed'))
  fireEvent.click(await screen.findByRole('button', { name: '插入终端' }))
  expect(await screen.findByText(copy.contentChanged)).toBeVisible()
  expect(send.mock.calls.filter(([frame]) => frame.kind === 'terminal_snippet')).toHaveLength(1)

  let finishVerification!: (response: Response) => void
  verify.mockImplementationOnce(() => new Promise(resolve => { finishVerification = resolve }))
  fireEvent.click(await screen.findByRole('button', { name: '插入终端' }))
  await waitFor(() => expect(verify).toHaveBeenCalledTimes(3))
  expect(within(panel()).queryByRole('button', { name: copy.hideTerminalTools })).toBeNull()
  let finishTransition!: () => void
  const finished = new Promise<void>(resolve => { finishTransition = resolve })
  Object.defineProperty(frame, 'getAnimations', { value: () => [{ transitionProperty: '--workspace-sidebar-progress', finished }] })
  fireEvent.click(screen.getByRole('button', { name: copy.hideTerminalTools }))
  expect(frame).toHaveAttribute('inert')
  expect(screen.getByText('printf fixture')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: copy.showTerminalTools })).toHaveFocus())
  await act(async () => finishVerification(create(ResponseSchema, { result: { case: 'snippets', value: { result: { case: 'rendered', value: { text: 'printf fixture' } } } } })))
  expect(send.mock.calls.filter(([frame]) => frame.kind === 'terminal_snippet')).toHaveLength(1)

  await act(async () => finishTransition())
  expect(screen.queryByText('printf fixture')).not.toBeInTheDocument()
  await chooseSnippet()
  fireEvent.click(await screen.findByRole('button', { name: '执行命令' }))
  expect(await screen.findByText('执行此命令？')).toBeInTheDocument()
  const revocation = create(EventSchema, { type: 'session', value: {
    case: 'session', value: { id: 'session', control: { generation: 3n } },
  } })
  await act(async () => { for (const listener of listeners) listener(revocation) })
  expect(screen.queryByText('执行此命令？')).not.toBeInTheDocument()
  expect(send.mock.calls.filter(([frame]) => frame.kind === 'terminal_snippet')).toHaveLength(1)
  expect(request.mock.calls.filter(([input]) => input.operation?.case === 'session' && input.operation.value.action === 'attach')).toHaveLength(1)
  view.rerender(<Fixture width={960} available={false} />)
  expect(screen.queryByRole('complementary', { name: copy.terminalTools })).not.toBeInTheDocument()
})

const rendering = vi.hoisted(() => ({
  pending: [] as (() => void)[],
  hold: false,
  keyHandler: null as ((event: KeyboardEvent) => boolean) | null,
  viewport: undefined as HTMLElement | undefined,
}))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    options = {}
    parser = { registerOscHandler: () => ({ dispose() {} }) }
    loadAddon() {}
    open(viewport: HTMLElement) { rendering.viewport = viewport }
    focus() {}
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) { rendering.keyHandler = handler }
    onData() { return { dispose() {} } }
    write(_data: Uint8Array, done: () => void) { if (rendering.hold) rendering.pending.push(done); else done() }
    dispose() {}
  },
}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }))

test('尺寸同步失败后，下一次布局会重新发送当前终端尺寸', async () => {
  let notifyResize!: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly update: () => void) {}
    observe(element: HTMLElement) {
      if (element !== rendering.viewport) return
      Object.defineProperties(element, { clientWidth: { value: 1000 }, clientHeight: { value: 500 } })
      notifyResize = this.update
    }
    unobserve() {}
    disconnect() {}
  })
  const client = new RemoteClient({} as ConstructorParameters<typeof RemoteClient>[0], {
    scope: { controller_id: 'phone' },
  } as RemoteConnection)
  const resize = vi.fn().mockRejectedValueOnce(new RemoteError('remote_recovering')).mockResolvedValue(create(ResponseSchema))
  vi.spyOn(client, 'send').mockResolvedValue()
  vi.spyOn(client, 'request').mockImplementation(async input => {
    const action = input.operation?.case === 'session' && input.operation.value.action
    if (action === 'attach') return create(ResponseSchema, { result: { case: 'attachment', value: { streamId: 'ssh-stream' } } })
    if (action === 'control_status') return create(ResponseSchema, { result: { case: 'control', value: { ownerDeviceId: 'phone', generation: 2n } } })
    if (action === 'resize') return resize(input.operation?.value)
    return create(ResponseSchema)
  })
  const copy = remoteCopy('zh-CN')
  const view = render(<RemoteTerminal client={client} session={create(SessionSchema, { id: 'session', generation: 1n })} copy={copy} theme="dark" />)
  try {
    await screen.findByRole('button', { name: copy.releaseControl })
    await screen.findByRole('alert')
    expect(resize).toHaveBeenCalledTimes(1)
    act(() => notifyResize())
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(resize).toHaveBeenCalledTimes(2)
    expect(resize).toHaveBeenLastCalledWith(expect.objectContaining({ columns: 80, rows: 24, controlGeneration: 2n }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: copy.inputStatus })) })
    expect(resize).toHaveBeenCalledTimes(2)
  } finally {
    view.unmount()
    vi.unstubAllGlobals()
  }
})

test('关闭终端后迟到的输入授权按原代次回收', async () => {
  let resolveAcquisition!: (value: Response) => void
  const acquisition = new Promise<Response>(resolve => { resolveAcquisition = resolve })
  const connection = { scope: { controller_id: 'phone' } } as RemoteConnection
  const client = new RemoteClient({} as ConstructorParameters<typeof RemoteClient>[0], connection)
  const request = vi.spyOn(client, 'request').mockImplementation(async input => {
    const action = input.operation?.case === 'session' ? input.operation.value.action : ''
    if (action === 'attach') return create(ResponseSchema, { result: { case: 'attachment', value: { streamId: 'stream' } } })
    if (action === 'control_acquire') return acquisition
    return create(ResponseSchema)
  })
  vi.spyOn(client, 'send').mockResolvedValue()
  const copy = remoteCopy('zh-CN')
  const view = render(<RemoteTerminal client={client} session={create(SessionSchema, { id: 'session', generation: 1n })} copy={copy} theme="dark" />)
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ operation: expect.objectContaining({ value: expect.objectContaining({ action: 'control_status' }) }) })))
  fireEvent.click(screen.getByRole('button', { name: copy.takeControl }))
  view.unmount()
  await act(async () => { resolveAcquisition(create(ResponseSchema, { result: { case: 'control', value: { ownerDeviceId: 'phone', generation: 9n } } })) })
  expect(request).toHaveBeenCalledWith({ operation: { case: 'session', value: { sessionId: 'session', generation: 1n, action: 'control_release', controlGeneration: 9n } } })
  expect(request.mock.calls.some(([input]) => input.operation?.case === 'session' && input.operation.value.action === 'resize')).toBe(false)
})

test('终端附着就绪前禁用接管，附着失败后显示断开状态', async () => {
  const copy = remoteCopy('zh-CN')
  const client = new RemoteClient({} as ConstructorParameters<typeof RemoteClient>[0], {
    scope: { controller_id: 'phone' },
  } as RemoteConnection)
  let rejectAttach!: (reason: Error) => void
  const attachment = new Promise<Response>((_, reject) => { rejectAttach = reject })
  const request = vi.spyOn(client, 'request').mockReturnValue(attachment)
  render(<RemoteTerminal client={client} session={create(SessionSchema, { id: 'session', generation: 1n })} copy={copy} theme="dark" />)

  const takeControl = screen.getByRole('button', { name: copy.takeControl })
  expect(screen.getByRole('status')).toHaveTextContent(copy.connecting)
  expect(takeControl).toBeDisabled()
  fireEvent.click(takeControl)
  expect(request).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledWith(expect.objectContaining({
    operation: expect.objectContaining({ value: expect.objectContaining({ action: 'attach' }) }),
  }))

  await act(async () => { rejectAttach(new Error('remote_attachment_invalid')) })
  expect(screen.getByRole('status')).toHaveTextContent(copy.disconnected)
  expect(takeControl).toBeDisabled()
  expect(screen.getByRole('button', { name: copy.inputStatus })).toBeDisabled()
})

test('本机收回输入权时立即停写，先发出的状态请求晚到也不能恢复旧授权', async () => {
  const copy = remoteCopy('zh-CN')
  const client = new RemoteClient({} as ConstructorParameters<typeof RemoteClient>[0], {scope:{controller_id:'phone'}} as RemoteConnection)
  let notify!: Parameters<typeof client.onEvent>[0]
  vi.spyOn(client, 'onEvent').mockImplementation(listener => {notify = listener; return () => {}})
  const granted = create(ResponseSchema, {result:{case:'control',value:{generation:2n,ownerDeviceId:'phone'}}})
  const released = create(ResponseSchema, {result:{case:'control',value:{generation:2n}}})
  let finish!: (result: Response) => void
  const status = vi.fn().mockResolvedValueOnce(granted).mockImplementationOnce(() => new Promise<Response>(resolve => {finish = resolve})).mockResolvedValue(released)
  vi.spyOn(client, 'send').mockResolvedValue()
  vi.spyOn(client, 'request').mockImplementation(async input => {
    const action = input.operation?.case === 'session' && input.operation.value.action
    if (action === 'attach') return create(ResponseSchema, {result:{case:'attachment',value:{streamId:'s'}}})
    if (action === 'control_status') return status()
    return create(ResponseSchema)
  })
  render(<RemoteTerminal client={client} session={create(SessionSchema,{id:'session',generation:1n})} copy={copy} theme="dark" />)
  expect(await screen.findByRole('button', {name:copy.releaseControl})).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(copy.controlling)
  const tab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true })
  expect(rendering.keyHandler!(tab)).toBe(true)
  fireEvent.click(screen.getByRole('button', {name:copy.inputStatus}))
  await act(async () => notify(create(EventSchema, {type:'session',value:{case:'session',value:{id:'session',control:{generation:0n}}}})))
  expect(screen.getByRole('status')).toHaveTextContent(copy.readOnly)
  expect(rendering.keyHandler!(tab)).toBe(false)
  expect(tab.defaultPrevented).toBe(false)
  await act(async () => finish(granted))
  expect(screen.getByRole('button', {name:copy.takeControl})).toBeInTheDocument()
})

for (const blocked of ['render', 'credit'] as const) {
  test(`切换终端时不被未完成的 ${blocked} 阻塞消息回执`, async () => {
    rendering.hold = blocked === 'render'
    rendering.pending = []
    let receive!: (frame: StreamFrame) => void | Promise<void>
    let finishCredit!: () => void
    const client = new RemoteClient({} as ConstructorParameters<typeof RemoteClient>[0], { scope: { controller_id: 'phone' } } as RemoteConnection)
    vi.spyOn(client, 'request').mockImplementation(async input => create(ResponseSchema, input.operation?.case === 'session' && input.operation.value.action === 'attach' ? { result: { case: 'attachment', value: { streamId: 'stream' } } } : {}))
    const send = vi.spyOn(client, 'send').mockResolvedValue()
    vi.spyOn(client, 'stream').mockImplementation((_id, callback) => { receive = callback; return () => {} })
    const view = render(<RemoteTerminal client={client} session={create(SessionSchema, { id: 'session', generation: 1n })} copy={remoteCopy('zh-CN')} theme="dark" />)
    await waitFor(() => expect(receive).toBeDefined())
    send.mockImplementation(() => new Promise<void>(resolve => { finishCredit = resolve }))
    let acknowledged = false
    await act(async () => {
      void Promise.resolve(receive(create(StreamFrameSchema, { kind: 'terminal_output', sequence: 1n, data: Uint8Array.of(65) }))).then(() => { acknowledged = true })
    })
    if (blocked === 'render') view.unmount()
    try { await waitFor(() => expect(acknowledged).toBe(true)) }
    finally {
      view.unmount()
      await act(async () => { rendering.pending.forEach(done => done()); finishCredit?.() })
      rendering.hold = false
    }
  })
}
