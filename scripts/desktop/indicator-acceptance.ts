import { app, BrowserWindow, screen, type Rectangle } from 'electron'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { WebSocketServer, WebSocket } from 'ws'
import { DesktopIndicatorRuntime } from '../../electron/desktopIndicator/runtime.ts'
import { indicatorBounds } from '../../electron/desktopIndicator/geometry.ts'
import { raiseWindowsIndicator } from '../../electron/desktopIndicator/platform.ts'
import { AppExitCoordinator } from '../../electron/appExitCoordinator.ts'
import type { DesktopControlSnapshot } from '../../common/contracts/desktop-controls.ts'

const exec = promisify(execFile)
function windowHandle(window: BrowserWindow) {
  const handle = window.getNativeWindowHandle()
  return handle.length === 8 ? handle.readBigInt64LE().toString() : handle.readInt32LE().toString()
}

async function checkWindowsOrder(probe: string, bar: BrowserWindow, badge: BrowserWindow) {
  const other = new BrowserWindow({ ...bar.getBounds(), frame: false, show: false, skipTaskbar: true, title: 'Termous 层级验收' })
  // 用真实 HWND 顺序验证窗口是否被遮挡，Electron 的置顶标记只作为附加断言。
  const order = async () => {
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', probe,
      '-Bar', windowHandle(bar), '-Badge', windowHandle(badge), '-Other', windowHandle(other)], { timeout: 5000, windowsHide: true })
    return JSON.parse(stdout) as { barAbove: boolean; badgeAbove: boolean; barAboveBadge: boolean; foreground: string }
  }
  try {
    other.show()
    const normal = await order()
    assert.equal(normal.barAbove, true, '状态条应在普通窗口上方')
    assert.equal(normal.badgeAbove, true, '徽标应在普通窗口上方')

    other.setAlwaysOnTop(true, 'screen-saver')
    other.moveTop()
    assert.equal(bar.isAlwaysOnTop(), true)
    await assertRestacked('同为置顶窗口覆盖后应恢复浮层层级')

    const moveTop = bar.moveTop
    let attempts = 0
    bar.moveTop = () => {
      if (++attempts < 3) throw new Error('模拟原生窗口暂时无法调整层级')
      moveTop.call(bar)
    }
    try {
      bar.setAlwaysOnTop(false)
      await assertRestacked('系统置顶标记丢失后应重试并恢复浮层层级', () => attempts >= 3)
    } finally {
      if (!bar.isDestroyed()) bar.moveTop = moveTop
    }

    other.setAlwaysOnTop(false)
    other.once('always-on-top-changed', () => other.hide())
    raiseWindowsIndicator(other)
    assert.equal(other.isVisible(), false, '置顶状态通知期间隐藏的窗口应保持隐藏')

    async function assertRestacked(message: string, ready = () => true) {
      const deadline = performance.now() + 4500
      do {
        assert.ok(!bar.isDestroyed() && !badge.isDestroyed(), '层级调整失败期间应保留原有浮层和收回入口')
        const actual = await order()
        assert.equal(actual.foreground, normal.foreground, '恢复置顶不应切换前台窗口')
        if (ready() && actual.barAbove && actual.badgeAbove && actual.barAboveBadge) return
        await new Promise(resolve => setTimeout(resolve, 100))
      } while (performance.now() < deadline)
      assert.fail(message)
    }
  } finally { other.destroy() }
}

async function main() {
const [renderer, electron, output, orderProbe] = process.argv.slice(2)
const profile = path.join(output, 'electron-profile')
await mkdir(profile)
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.on('window-all-closed', () => { /* 崩溃恢复期间保持测试进程存活。 */ })
const snapshot: DesktopControlSnapshot = { instance_id: 'fixture-core', controls: [{
  target: { kind: 'host_desktop', instance_id: 'fixture-capture', host: { id: 'display', title: '测试桌面', kind: 'screen', generation: 1 } },
  reference: 'a'.repeat(64), source: 'agent', name: 'Termous Agent', active: true,
}] }
let current = snapshot
let reclaims = 0
const server = createServer(async (req, res) => {
  if (req.url === '/api/v1/desktop-controls/reclaim') {
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    assert.equal(request.reference, current.controls[0]?.reference)
    reclaims++
    current = { ...snapshot, controls: [] }
    publish()
    res.writeHead(204).end()
    return
  }
  res.writeHead(404).end()
})
const ws = new WebSocketServer({ server, path: '/api/v1/desktop-controls/events' })
const publish = () => { for (const c of ws.clients) if (c.readyState === WebSocket.OPEN) c.send(JSON.stringify(current)) }
ws.on('connection', publish)
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
assert.ok(address && typeof address !== 'string')
const url = `http://127.0.0.1:${address.port}`
const until = async (check: () => boolean | Promise<boolean>) => {
  const limit = Date.now() + 15000
  while (!await check()) {
    if (Date.now() > limit) throw new Error('等待浮层状态超时')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}
let runtime: DesktopIndicatorRuntime | undefined
let exitCommitted = false
let exitCode = 0
let stackingWarnings = 0
const createRuntime = () => new DesktopIndicatorRuntime({ config: async () => ({ apiBaseUrl: url, apiToken: 'fixture-token', version: 'test' }),
  exitCommitted: () => exitCommitted,
  appearance: () => ({ language: 'zh-CN', theme: 'dark' }), preload: path.join(electron, 'desktop-indicator-preload.cjs'),
  renderer: path.join(renderer, 'index.html'),
  warn: code => { if (code === 'desktop_indicator_stacking_failed') stackingWarnings++; console.log(code) },
  reclaimFailed: () => { throw new Error('不应触发收回失败') },
})
try {
  await app.whenReady()
  runtime = createRuntime()
  runtime.start()
  await until(() => BrowserWindow.getAllWindows().filter(w => w.isVisible()).length === 2)
  const bar = BrowserWindow.getAllWindows().find(w => w.isFocusable())!
  const badge = BrowserWindow.getAllWindows().find(w => !w.isFocusable())!
  await until(() => bar.webContents.executeJavaScript("Boolean(document.querySelector('button'))"))
  assert.equal(bar.isAlwaysOnTop(), true)
  assert.equal(badge.isAlwaysOnTop(), true)
  assert.equal(bar.isFocused(), false)
  assert.equal(badge.isFocused(), false)
  if (process.platform === 'win32') {
    await checkWindowsOrder(orderProbe, bar, badge)
    assert.equal(stackingWarnings, 1, '连续的层级调整失败应合并为一次诊断')
  }
  assert.equal(await badge.webContents.executeJavaScript('Boolean(window.termous || window.termousDesktopAutomation)'), false)
  await assert.rejects(badge.webContents.executeJavaScript(`window.termousDesktopIndicator.reclaim(${JSON.stringify({ instance_id: snapshot.instance_id, ...snapshot.controls[0] })})`))
  await writeFile(path.join(output, 'bar.png'), (await bar.webContents.capturePage()).toPNG())
  await writeFile(path.join(output, 'badge.png'), (await badge.webContents.capturePage()).toPNG())
  // 在真实的透明小窗口内检查省略与右边距，避免主界面的最小宽度把圆角挤出视口。
  const device = { id: 'device-987654', name: '测试工作站 MacBook Pro '.repeat(5).trim() }
  current = { ...snapshot, controls: [{ ...snapshot.controls[0], source: 'remote', remote_device: device, reference: 'd'.repeat(64) }] }
  publish()
  await until(async () => (await badge.webContents.executeJavaScript('document.body.innerText')).includes('MacBook'))
  const metrics = await badge.webContents.executeJavaScript(`(() => {
    const label = document.querySelector('.termous-antd-root span')
    return { text: document.body.innerText.trim(), fits: label.parentElement.getBoundingClientRect().right < innerWidth,
      truncated: label.scrollWidth > label.clientWidth && getComputedStyle(label).textOverflow === 'ellipsis' }
  })()`)
  assert.deepEqual(metrics, { text: device.name, fits: true, truncated: true })
  await until(async () => (await bar.webContents.executeJavaScript("document.querySelector('[role=status] span[title]')?.title"))?.includes(device.id))
  await writeFile(path.join(output, 'badge-long.png'), (await badge.webContents.capturePage()).toPNG())
  // 模拟窗口管理器改变收回条位置。即使鼠标不动，也应恢复到当前工作区的右下角。
  const anchor = bar.getBounds()
  bar.setPosition(anchor.x - 64, anchor.y - 48, false)
  await until(() => {
    const point = screen.getCursorScreenPoint()
    const expected = indicatorBounds(point, screen.getDisplayNearestPoint(point).workArea).bar
    const actual = bar.getBounds()
    return Math.abs(actual.x - expected.x) <= 1 && Math.abs(actual.y - expected.y) <= 1
  })
  await bar.webContents.executeJavaScript("document.querySelector('button').click()")
  await until(() => BrowserWindow.getAllWindows().every(w => !w.isVisible()))
  assert.equal(reclaims, 1)
  if (process.platform === 'win32') {
    const target = new BrowserWindow({ x: 100, y: 120, width: 440, height: 280, show: false, frame: false, skipTaskbar: true })
    const occluder = new BrowserWindow({ x: 280, y: 180, width: 260, height: 220, show: false, frame: false, skipTaskbar: true })
    const control = { ...snapshot.controls[0], reference: 'c'.repeat(64), source: 'remote',
      target: { kind: 'host_desktop', instance_id: 'fixture-capture',
        host: { id: 'window', title: '测试窗口', kind: 'window', generation: 1 } } } as const
    const order = async (probe: BrowserWindow) => {
      const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', orderProbe,
        '-Bar', windowHandle(probe), '-Badge', windowHandle(target), '-Other', windowHandle(occluder), '-ProbeInput'], { timeout: 5000, windowsHide: true })
      return JSON.parse(stdout) as { barAbove: boolean; barAboveBadge: boolean; foreground: string; passesInput: boolean; captureAffinity: number;
        probeBounds: Rectangle; targetBounds: Rectangle }
    }
    const assertWindowBounds = ({ probeBounds, targetBounds }: Awaited<ReturnType<typeof order>>) => {
      // Electron 的窗口尺寸以整数 DIP 设置，允许每条物理边有一个 DIP 的取整差。
      const tolerance = Math.ceil(screen.getDisplayMatching(target.getBounds()).scaleFactor)
      assert.ok(Math.abs(probeBounds.x - targetBounds.x) <= tolerance, '浮层左边缘应对齐目标')
      assert.ok(Math.abs(probeBounds.y - targetBounds.y) <= tolerance, '浮层上边缘应对齐目标')
      assert.ok(Math.abs(probeBounds.x + probeBounds.width - targetBounds.x - targetBounds.width) <= tolerance, '浮层右边缘应对齐目标')
      assert.ok(Math.abs(probeBounds.y + probeBounds.height - targetBounds.y - targetBounds.height) <= tolerance, '浮层下边缘应对齐目标')
    }
    try {
      target.showInactive()
      occluder.show()
      const { foreground, targetBounds } = await order(target)
      const indicator = { control, media_source_id: `window:${windowHandle(target)}:0`, bounds: targetBounds, topmost: false,
        pointer: { x: targetBounds.x + 160, y: targetBounds.y + 140 } }
      current = { ...snapshot, controls: [control], window_indicator: indicator }
      publish()
      const visibleOverlay = () => BrowserWindow.getAllWindows().find(w => w.isVisible() && !w.isFocusable())
      await until(() => bar.isVisible() && !badge.isVisible() && Boolean(visibleOverlay()))
      let overlay = visibleOverlay()!
      const pointerSelector = '[data-window-control-pointer]'
      const pointerHotspot = (): Promise<{ x: number; y: number } | undefined> => overlay.webContents.executeJavaScript(`(() => {
        const transform = document.querySelector('${pointerSelector}')?.getScreenCTM()
        if (!transform) return undefined
        const { x, y } = new DOMPoint(2, 2).matrixTransform(transform)
        return { x, y }
      })()`)
      const pointerAt = async (x: number, y: number) => {
        const point = await pointerHotspot()
        return point !== undefined && Math.abs(point.x - x) < 0.05 && Math.abs(point.y - y) < 0.05
      }
      const dip = screen.screenToDipRect(null, targetBounds)
      await until(() => pointerAt(160 * dip.width / targetBounds.width, 140 * dip.height / targetBounds.height))
      const windowOrder = await order(overlay)
      assertWindowBounds(windowOrder)
      assert.equal(windowOrder.barAboveBadge, true, '浮层应位于目标上方')
      assert.equal(windowOrder.barAbove, false, '覆盖窗口应遮住浮层')
      assert.equal(windowOrder.passesInput, true, '浮层应穿透鼠标')
      assert.ok(windowOrder.captureAffinity === 17 || windowOrder.captureAffinity === 1, '浮层应设置捕获保护')
      assert.equal(overlay.isFocused(), false)
      assert.equal(windowOrder.foreground, foreground, '浮层不应移动前台焦点')
      // 记录透明高亮与虚拟指针，只截取测试浮层自己的 Renderer。
      await writeFile(path.join(output, 'window.png'), (await overlay.webContents.capturePage()).toPNG())
      const readBounds = overlay.getBounds.bind(overlay)
      const setBounds = overlay.setBounds.bind(overlay)
      let boundsWrites = 0
      // 模拟 Windows 把已设置的窗口边缘四舍五入到相邻像素。
      overlay.getBounds = () => { const reported = readBounds(); return { ...reported, width: reported.width + 1 } }
      overlay.setBounds = (...args) => { boundsWrites++; setBounds(...args) }
      const rootCursor = { media_source_id: indicator.media_source_id, topmost: false, x: targetBounds.x, y: targetBounds.y }
      const moveCursor = (cursor: typeof rootCursor) => {
        current = { ...current, window_indicator: { ...indicator, pointer: undefined, cursor } }
        publish()
      }
      const otherCursor = () => BrowserWindow.getAllWindows().find(w => w !== overlay && !w.isFocusable() && w.isVisible())
      try {
        for (const offset of [6, 30, 75]) {
          moveCursor({ ...rootCursor, x: rootCursor.x + offset, y: rootCursor.y + 12 })
          await until(() => pointerAt(offset * dip.width / targetBounds.width, 12 * dip.height / targetBounds.height))
          assert.equal(otherCursor(), undefined, '主窗内移动时只应在已有浮层上绘制指针')
        }
        moveCursor({ ...rootCursor, media_source_id: `window:${windowHandle(occluder)}:0` })
        await until(async () => Boolean(otherCursor()) && !await pointerHotspot())
        moveCursor(rootCursor)
        await until(() => pointerAt(0, 0))
        await until(() => !otherCursor())
        assert.equal(boundsWrites, 0, '指针更新不应重复设置相同的窗口边界')
      } finally {
        overlay.getBounds = readBounds
        overlay.setBounds = setBounds
      }
      await assert.rejects(overlay.webContents.executeJavaScript(`window.termousDesktopIndicator.reclaim(${JSON.stringify({ instance_id: current.instance_id, ...control })})`))

      const crashedOverlay = overlay
      crashedOverlay.webContents.forcefullyCrashRenderer()
      await until(() => crashedOverlay.isDestroyed())
      assert.ok(!bar.isDestroyed() && bar.isVisible(), '目标浮层异常时应保留收回控制入口')
      await until(() => Boolean(visibleOverlay()))
      overlay = visibleOverlay()!
      await until(() => pointerAt(0, 0))

      target.show()
      target.setAlwaysOnTop(true, 'screen-saver')
      assert.equal(target.isAlwaysOnTop(), true, '验收目标应已进入置顶层级')
      current = { ...current, window_indicator: { ...indicator, topmost: true } }
      publish()
      await until(() => overlay.isAlwaysOnTop())
      assert.equal((await order(overlay)).barAboveBadge, true, '高亮应位于置顶目标上方')

      target.minimize()
      current = { ...current, window_indicator: undefined }
      publish()
      await until(() => !overlay.isVisible() && bar.isVisible())
      target.restore()
      target.setAlwaysOnTop(false)
      target.setPosition(155, 145)
      const workflow = { ...control, source: 'workflow' }
      const restored = (await order(target)).targetBounds
      current = { ...current, controls: [workflow], window_indicator: { ...indicator, control: workflow, bounds: restored, pointer: undefined } }
      publish()
      await until(async () => overlay.isVisible() && await overlay.webContents.executeJavaScript("document.body.innerText.includes('流程执行')"))
      assertWindowBounds(await order(overlay))
      assert.equal(await overlay.webContents.executeJavaScript(`Boolean(document.querySelector('${pointerSelector}'))`), false)
      for (const [source, label] of [['mcp', 'MCP 托管'], ['agent', 'AI 托管']]) {
        current = { ...snapshot, controls: [], window_indicator: {
          ...indicator, control: { ...control, source }, activity: true, pointer: undefined, bounds: restored,
        } }
        publish()
        await until(async () => !bar.isVisible() && await overlay.webContents.executeJavaScript(`document.body.innerText.includes(${JSON.stringify(label)})`))
      }
    } finally {
      current = { ...snapshot, controls: [] }
      publish()
      target.destroy()
      occluder.destroy()
    }
    await until(() => BrowserWindow.getAllWindows().every(w => !w.isVisible()))
  }
  // 隐藏期间没有定位定时器，也必须通过 closed 事件处理外部强制销毁。
  const hidden = BrowserWindow.getAllWindows()
  bar.destroy()
  assert.equal(hidden.every(window => window.isDestroyed()), true)
  publish()
  current = { ...snapshot, controls: [{ ...snapshot.controls[0], reference: 'b'.repeat(64) }] }
  publish()
  await until(() => BrowserWindow.getAllWindows().filter(w => w.isVisible()).length === 2)
  for (const client of ws.clients) client.terminate()
  await until(() => BrowserWindow.getAllWindows().every(w => !w.isVisible()))
  assert.equal(reclaims, 1)
  await until(() => BrowserWindow.getAllWindows().filter(w => w.isVisible()).length === 2)
  const old = BrowserWindow.getAllWindows()[0]
  const oldRenderer = old.webContents
  oldRenderer.forcefullyCrashRenderer()
  await until(() => old.isDestroyed())
  await until(() => BrowserWindow.getAllWindows().filter(w => w.isVisible()).length === 2)
  assert.equal(reclaims, 1)
  const recovered = BrowserWindow.getAllWindows()
  // 模拟旧渲染进程的迟到通知，不能把已经恢复的新窗口再次销毁。
  oldRenderer.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 })
  assert.equal(recovered.every(window => !window.isDestroyed()), true)
  await until(() => BrowserWindow.getAllWindows().find(w => w.isFocusable())!.webContents.executeJavaScript("Boolean(document.querySelector('button'))"))
  // 第一次退出被取消，浮层继续展示；确认退出后必须能到达 will-quit。
  const visible = BrowserWindow.getAllWindows()
  app.once('before-quit', event => event.preventDefault())
  app.quit()
  assert.equal(visible.every(w => !w.isDestroyed() && w.isVisible()), true)
  let reachedWillQuit = false
  app.once('will-quit', event => { event.preventDefault(); reachedWillQuit = true })
  exitCommitted = true
  app.quit()
  await until(() => reachedWillQuit)
  assert.equal(BrowserWindow.getAllWindows().length, 0)
  assert.equal(reclaims, 1)
  runtime.close()
  exitCommitted = false
  runtime = createRuntime()
  runtime.start()
  await until(() => BrowserWindow.getAllWindows().filter(w => w.isVisible()).length === 2)
  let closeError: unknown
  let coordinatedQuit = false
  app.once('will-quit', event => {
    event.preventDefault()
    coordinatedQuit = true
    try { runtime!.close() } catch (error) { closeError = error }
  })
  // 与主入口一致：协调器先强制销毁窗口，will-quit 再释放浮层连接。
  const coordinator = new AppExitCoordinator({
    shutdownCore: async () => true,
    prepareForExit: () => { exitCommitted = true },
    closeAllWindows: () => { for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.destroy() },
    quitApplication: () => app.quit(),
    reportError: (_event, error) => { closeError = error },
  })
  await coordinator.requestApplicationExit('main_window')
  await until(() => coordinatedQuit)
  assert.equal(closeError, undefined)
  assert.equal(BrowserWindow.getAllWindows().length, 0)
  assert.equal(reclaims, 1)
  runtime.close()
  runtime.start()
  publish()
  await new Promise(resolve => setTimeout(resolve, 2200))
  assert.equal(BrowserWindow.getAllWindows().length, 0)
  assert.equal(ws.clients.size, 0)
  assert.equal(reclaims, 1)
  console.log('桌面浮层原生验收通过，覆盖沙箱、窗口层级与焦点、来源和指针、收回、断线、崩溃恢复及退出。')
  await writeFile(path.join(output, 'result.json'), JSON.stringify({ passed: true, platform: process.platform, reclaims }))
} catch (error) { console.error(error); exitCode = 1 }
finally {
  runtime?.close()
  for (const client of ws.clients) client.terminate()
  ws.close()
  server.close()
  app.exit(exitCode)
}
}
void main().catch(error => { console.error(error); app.exit(1) })
