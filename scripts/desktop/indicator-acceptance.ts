import { app, BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { WebSocketServer, WebSocket } from 'ws'
import { DesktopIndicatorRuntime } from '../../electron/desktopIndicator/runtime.ts'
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
  await bar.webContents.executeJavaScript("document.querySelector('button').click()")
  await until(() => BrowserWindow.getAllWindows().every(w => !w.isVisible()))
  assert.equal(reclaims, 1)
  // 隐藏期间没有定位定时器，也必须通过 closed 事件处理外部强制销毁。
  const hidden = BrowserWindow.getAllWindows()
  hidden[0].destroy()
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
  console.log('桌面浮层原生验收通过，覆盖沙箱、置顶、焦点保留、收回、重授权、断线、崩溃恢复和退出。')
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
