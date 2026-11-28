import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { create } from '@bufbuild/protobuf'
import { EventSchema, ResponseSchema, SessionSchema, StreamFrameSchema, type Response, type StreamFrame } from '@termous/remote-protocol'
import { expect, test, vi } from 'vitest'
import { RemoteClient } from '#entities/remote-control'
import type { RemoteConnection } from '#common/contracts'
import { remoteCopy } from '../model/copy'
import { RemoteTerminal } from './RemoteTerminal'

const rendering = vi.hoisted(() => ({
  pending: [] as (() => void)[],
  hold: false,
  keyHandler: null as ((event: KeyboardEvent) => boolean) | null,
}))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    options = {}
    parser = { registerOscHandler: () => ({ dispose() {} }) }
    loadAddon() {}
    open() {}
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) { rendering.keyHandler = handler }
    onData() { return { dispose() {} } }
    write(_data: Uint8Array, done: () => void) { if (rendering.hold) rendering.pending.push(done); else done() }
    dispose() {}
  },
}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }))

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
