import RFB from '@novnc/novnc'
import { serveVncExecution, VncDesktopExecution, type ExecutionChannel } from '@termous/remote-protocol/vnc'
import { expect, test, vi } from 'vitest'

const viewer = { id: 'original', generation: 1, owner: 'local-viewer', remaining_ms: 30_000, expires_at: '1' }
const workflow = { ...viewer, id: 'trial', generation: 2, owner: 'workflow' }

function fixture() {
  // 使用实际 noVNC 的输入开关和挂起逻辑，替代网络、绘制及物理键盘。
  const rfb = Object.assign(Object.create(RFB.prototype) as RFB, {
    _listeners: new Map(), _rfbConnectionState: 'connected', _localInputEnabled: false,
    _keyboard: { _keyDownList: {} as Record<string, number>, _altGrArmed: false, grab: vi.fn(), ungrab: vi.fn() },
    _mouseButtonMask: 0, _viewportDragging: false, _pendingRemoteResize: false,
    _mousePos: { x: 6, y: 7 }, _sendMouse: vi.fn(), sendPointer: vi.fn(), sendKey: vi.fn(),
    _fbWidth: 800, _fbHeight: 600, _desktopEpoch: 1, _desktopSequence: 4, _desktopCapturedAt: 100,
  })
  const execution = new VncDesktopExecution(rfb, 7, vi.fn())
  execution.setControl(viewer)
  return { rfb, execution }
}

test('VNC 在原执行桥内借用和归还，连续观看且不重放人工输入', () => {
  const { rfb, execution } = fixture()
  let reply: unknown
  const socket: ExecutionChannel = {
    readyState: 1, bufferedAmount: 0, onopen: null, onmessage: null, onerror: null, onclose: null,
    close: vi.fn(), send(data) { reply = JSON.parse(String(data)) },
  }
  const stop = serveVncExecution(socket, execution, new AbortController().signal, vi.fn())
  const call = (data: object) => socket.onmessage?.({ data: JSON.stringify(data) })
  try {
    call({ id: '1', action: 'describe' })
    expect(reply).toMatchObject({ id: '1', local_borrow: true, state: { control: viewer } })
    const request = { id: '2', action: 'borrow_local', borrow_from: viewer.id, control: workflow }
    rfb._keyboard._keyDownList.ShiftLeft = 1
    call(request)
    expect(reply).toEqual({ id: '2', error: 'desktop_busy' })
    expect(rfb._localInputEnabled).toBe(true)
    delete rfb._keyboard._keyDownList.ShiftLeft
    call({ ...request, id: '3' })
    expect(reply).toEqual({ id: '3' })
    expect(rfb._localInputEnabled).toBe(false)
    expect(rfb._sendMouse).not.toHaveBeenCalled()
    rfb._desktopSequence++
    expect(execution.describe()).toMatchObject({ available: true, frame_sequence: 5, control: workflow })
    execution.execute({ expected_connection_generation: 7, lease_id: workflow.id, control_generation: 2,
      sequence: 1, display_epoch: 1, operation: { kind: 'button', button: 'left', down: true, x: 12, y: 14 } })
    call({ id: '4', action: 'control' })
    expect(rfb.sendPointer.mock.calls).toEqual([[12, 14, 1], [12, 14, 0]])
    call({ id: '5', action: 'control', control: { ...viewer, id: 'new', generation: 3 } })
    call({ ...request, id: '6' })
    expect(reply).toEqual({ id: '6', error: 'desktop_control_stale' })
    expect(rfb._localInputEnabled).toBe(true)
    expect(socket.close).not.toHaveBeenCalled()
  } finally { stop() }
})

test('VNC 拖动、AltGr 判定和分辨率协商期间拒绝借用且不清空按键', () => {
  const { rfb, execution } = fixture()
  try {
    rfb._keyboard.ungrab.mockClear()
    const borrow = () => execution.borrowLocal(viewer.id, workflow)
    rfb._mouseButtonMask = 1
    expect(borrow).toThrow('desktop_busy')
    rfb._mouseButtonMask = 0
    rfb._viewportDragging = true
    expect(borrow).toThrow('desktop_busy')
    rfb._viewportDragging = false
    rfb._keyboard._altGrArmed = true
    expect(borrow).toThrow('desktop_busy')
    rfb._keyboard._altGrArmed = false
    rfb._pendingRemoteResize = true
    expect(borrow).toThrow('desktop_busy')
    expect(execution.describe().control).toEqual(viewer)
    expect(rfb._keyboard.ungrab).not.toHaveBeenCalled()
    expect(rfb._localInputEnabled).toBe(true)
  } finally { execution.dispose() }
})
