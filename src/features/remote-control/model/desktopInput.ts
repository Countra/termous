import type { RemoteDesktopSession } from '@termous/remote-protocol/desktop'
import { desktopVideoRect } from './desktopVideoRect'

// 播放器只转换原始桌面坐标；限频和编号前合并由共享输入窗口统一处理。
export function bindDesktopInput(target: HTMLVideoElement, session: RemoteDesktopSession, failed: (error: unknown) => void) {
  const abort = new AbortController()
  const keys = new Set<string>()
  const buttons = new Map<'left' | 'middle' | 'right', number>()
  let position = { x: 0, y: 0 }
  let insideVideo = false
  let generation = session.inputEpoch
  const current = () => {
    if (generation !== session.inputEpoch) {
      generation = session.inputEpoch
      keys.clear(); buttons.clear()
      insideVideo = false
    }
    return session.owned
  }
  const send = (operation: Parameters<RemoteDesktopSession['input']>[0]) => { try { session.input(operation) } catch (error) { failed(error) } }
  const leave = () => {
    if (current() && insideVideo && session.windowPointerLeave) send({ kind: 'pointer_leave' })
    insideVideo = false
  }
  const point = (event: PointerEvent | WheelEvent) => {
    const box = target.getBoundingClientRect(), size = session.dimensions
    const rect = desktopVideoRect(box, size, target.videoWidth, target.videoHeight, target.style.objectFit === 'fill')
    if (!rect) return
    const x = (event.clientX - box.left - rect.left) / rect.scaleX
    const y = (event.clientY - box.top - rect.top) / rect.scaleY
    if (x < 0 || y < 0 || x >= size.width || y >= size.height) return
    return { x: Math.floor(x), y: Math.floor(y) }
  }
  const pointer = (event: PointerEvent) => {
    if (!current()) return
    // 捕获期间在画面外松开仍需发送边沿，沿用最后有效坐标以免遗留按下状态。
    const inside = point(event)
    const p = inside ?? (event.type === 'pointerup' ? position : undefined)
    if (!p) { leave(); return }
    event.preventDefault(); position = p
    if (inside) insideVideo = true
    if (event.type === 'pointermove') { send({ kind: 'move', ...p }); return }
    const button = (['left', 'middle', 'right'] as const)[event.button]
    if (!button) return
    if (buttons.has(button) && buttons.get(button) !== event.pointerId) return
    const down = event.type === 'pointerdown'
    if (down) { target.focus(); target.setPointerCapture(event.pointerId); buttons.set(button, event.pointerId) } else { if (!buttons.delete(button)) return }
    const confirmClick = !down && button === 'left' && inside !== undefined
    if (!inside) leave()
    send({ kind: 'button', button, down, ...p, ...(confirmClick ? { confirmClick } : {}) })
  }
  const release = () => {
    leave()
    if (current()) { for (const code of keys) send({ kind: 'key', code, down: false }); for (const button of buttons.keys()) send({ kind: 'button', button, down: false, ...position }) }
    keys.clear(); buttons.clear()
  }
  const key = (event: KeyboardEvent) => {
    if (!current() || event.isComposing || event.code === 'Unidentified') return
    event.preventDefault()
    const down = event.type === 'keydown'
    // 布局切换已在宿主清理按下状态，旧手势的自动重复或抬键不能落入新的窗口区域。
    if ((!down || event.repeat) && !keys.has(event.code)) return
    if (down) keys.add(event.code); else keys.delete(event.code)
    send({ kind: 'key', code: event.code, down })
  }
  for (const name of ['pointerdown', 'pointerup', 'pointermove'] as const) target.addEventListener(name, pointer, { signal: abort.signal })
  for (const name of ['keydown', 'keyup'] as const) target.addEventListener(name, key, { signal: abort.signal })
  target.addEventListener('blur', release, { signal: abort.signal })
  target.addEventListener('pointercancel', release, { signal: abort.signal })
  target.addEventListener('lostpointercapture', () => { if (buttons.size) release() }, { signal: abort.signal })
  target.addEventListener('pointerleave', leave, { signal: abort.signal })
  target.addEventListener('contextmenu', event => event.preventDefault(), { signal: abort.signal })
  target.addEventListener('wheel', event => {
    if (!current()) return
    const p = point(event)
    if (!p) { leave(); return }
    if (!event.deltaY && !event.deltaX) return
    insideVideo = true
    event.preventDefault()
    send({ kind: 'wheel', ...p, delta: Math.sign(event.deltaY || event.deltaX) * 120, horizontal: !event.deltaY })
  }, { passive: false, signal: abort.signal })
  return () => { release(); abort.abort() }
}
