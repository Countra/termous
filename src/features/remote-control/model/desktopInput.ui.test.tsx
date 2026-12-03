import { afterEach, expect, it, vi } from 'vitest'
import type { RemoteDesktopSession } from '@termous/remote-protocol/desktop'
import { bindDesktopInput } from './desktopInput'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

function fixture(windowPointerLeave = false) {
  const target = document.createElement('video')
  target.setPointerCapture = vi.fn()
  target.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect
  const input = vi.fn()
  const session = { owned: true, windowPointerLeave, controlGeneration: 1n, switchRevision: 0, get inputEpoch() { return `${this.switchRevision}:${this.controlGeneration}` }, dimensions: { width: 200, height: 100 }, input }
  const dispose = bindDesktopInput(target, session as unknown as RemoteDesktopSession, error => { throw error })
  const pointer = (type: string, x: number, y: number, pointerId = 1) => {
    const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0 })
    Object.defineProperty(event, 'pointerId', { value: pointerId })
    target.dispatchEvent(event)
  }
  return { target, session, input, pointer, dispose }
}

it('新布局只接收新按键；长按产生的旧重复键和抬键均被取消', () => {
  const f = fixture()
  const key = (type: string, repeat = false) => f.target.dispatchEvent(new KeyboardEvent(type, { code: 'KeyA', repeat }))
  key('keydown')
  f.session.switchRevision++
  key('keydown', true)
  key('keyup')
  key('keydown')
  key('keyup')
  expect(f.input.mock.calls.map(([v]) => v.down)).toEqual([true, true, false])
  f.dispose()
})

it('点击以解码画面的实际留白和已呈现画布计算', () => {
  const f = fixture()
  f.session.dimensions = { width: 300, height: 100 }
  Object.defineProperties(f.target, { videoWidth: { value: 298 }, videoHeight: { value: 98 } })
  f.pointer('pointerdown', 100, 12)
  expect(f.input).not.toHaveBeenCalled()
  f.pointer('pointerdown', 100, 50)
  expect(f.input.mock.calls[0][0]).toMatchObject({ x: 150, y: 50 })
  f.dispose()
})

it('窗口主动填满已呈现画布时命中边缘，不重复扣除解码留白', () => {
  const f = fixture(true)
  f.target.style.objectFit = 'fill'
  f.session.dimensions = { width: 300, height: 100 }
  Object.defineProperties(f.target, { videoWidth: { value: 298 }, videoHeight: { value: 98 } })
  f.pointer('pointerdown', 100, 0)
  f.pointer('pointerup', 100, 99)
  expect(f.input.mock.calls.map(([v]) => [v.x, v.y])).toEqual([[150, 0], [150, 99]])
  f.dispose()
})

it('releases a captured button outside the video at the last valid coordinate', () => {
  const f = fixture()
  f.pointer('pointerdown', 30, 40)
  f.pointer('pointerup', 250, 150)
  expect(f.input.mock.calls.map(([v]) => v)).toEqual([
    { kind: 'button', button: 'left', down: true, x: 30, y: 40 },
    { kind: 'button', button: 'left', down: false, x: 30, y: 40 },
  ])
  f.dispose()
})

it('窗口指针先离开再释放，正常完成的点击保持悬停', () => {
  const f = fixture(true)
  f.pointer('pointerdown', 30, 40)
  f.pointer('pointerup', 250, 150)
  expect(f.input.mock.calls.map(([v]) => v)).toEqual([
    { kind: 'button', button: 'left', down: true, x: 30, y: 40 },
    { kind: 'pointer_leave' },
    { kind: 'button', button: 'left', down: false, x: 30, y: 40 },
  ])
  f.input.mockClear()
  f.pointer('pointerdown', 32, 40)
  f.pointer('pointerup', 32, 40)
  f.target.dispatchEvent(new Event('lostpointercapture'))
  expect(f.input).toHaveBeenCalledTimes(2)
  f.dispose()
})

it('只有画面内真实完成的左键点击才能确认释放', () => {
  const f = fixture()
  f.pointer('pointerdown', 10, 20)
  f.pointer('pointerup', 31, 32, 2)
  f.pointer('pointerup', 12, 22)
  f.pointer('pointerdown', 50, 40)
  f.target.dispatchEvent(new Event('blur'))
  f.pointer('pointerdown', 70, 30)
  f.target.dispatchEvent(new Event('pointercancel'))
  f.dispose()
  expect(f.input.mock.calls.map(([value]) => value).filter(value => !value.down)).toEqual([
    { kind: 'button', button: 'left', down: false, x: 12, y: 22, confirmClick: true },
    { kind: 'button', button: 'left', down: false, x: 50, y: 40 },
    { kind: 'button', button: 'left', down: false, x: 70, y: 30 },
  ])
})

it('passes movement directly to the shared window and never releases old pressed state under a replacement lease', () => {
  const f = fixture()
  f.pointer('pointerdown', 10, 20)
  f.pointer('pointermove', 40, 50)
  f.session.controlGeneration = 2n
  f.target.dispatchEvent(new Event('lostpointercapture'))
  expect(f.input).toHaveBeenCalledTimes(2)
  expect(f.input.mock.calls[1][0]).toEqual({ kind: 'move', x: 40, y: 50 })
  f.dispose()
})

it('clears held keys and buttons when pointer capture is lost', () => {
  const f = fixture()
  f.pointer('pointerdown', 10, 20)
  f.target.dispatchEvent(new KeyboardEvent('keydown', { code: 'ControlLeft' }))
  f.target.dispatchEvent(new Event('lostpointercapture'))
  expect(f.input.mock.calls.slice(-2).map(([v]) => v)).toEqual([
    { kind: 'key', code: 'ControlLeft', down: false },
    { kind: 'button', button: 'left', down: false, x: 10, y: 20 },
  ])
  f.dispose()
})

it('切换立即丢弃旧按下状态，即使保留原控制租约', () => {
  const f = fixture()
  f.pointer('pointerdown', 10, 20)
  f.session.switchRevision++
  f.session.owned = false
  f.target.dispatchEvent(new Event('lostpointercapture'))
  f.session.owned = true
  f.pointer('pointerup', 10, 20)
  expect(f.input).toHaveBeenCalledTimes(1)
  f.dispose()
})
