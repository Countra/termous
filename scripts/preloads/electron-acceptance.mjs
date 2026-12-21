import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, clipboard, ipcMain } from 'electron'
import { sandboxPreloadEntries } from '../build/preload-entries.mjs'
import { registerTextClipboardIPC } from '../../electron/system-clipboard/text-ipc.ts'
import { registerStartupIPC } from '../../electron/startupIPC.ts'

// Electron 启动选项会改变 argv 的位置，验收目录以入口文件的位置为准。
const output = path.dirname(fileURLToPath(import.meta.url))
const preloads = process.env.TERMOUS_PRELOAD_ACCEPTANCE_DIR
const nativeClipboard = process.env.TERMOUS_PRELOAD_NATIVE_CLIPBOARD === '1'
// 验收按顺序销毁窗口，全部探测结束后再显式退出宿主。
app.on('window-all-closed', () => {})
const windows = []
const failures = []

function assertClipboardText(actual, expected, stage) {
  // 原生验收时剪贴板可能被其他应用覆盖，断言失败也不将正文写入构建日志。
  assert.ok(actual === expected, `${stage}读回内容不符（${nativeClipboard ? '系统' : '内存'}剪贴板）`)
}

async function create(entry, sandbox = true) {
  const window = new BrowserWindow({ show: false, webPreferences: {
    preload: path.join(preloads, `${entry}.cjs`), sandbox, contextIsolation: true, nodeIntegration: false,
  } })
  windows.push(window)
  window.webContents.on('preload-error', (_event, file, error) => {
    failures.push(`${entry}: ${error.message}`)
    console.error(`验收 preload 加载失败 ${file}`, error)
  })
  window.webContents.on('render-process-gone', (_event, details) => {
    failures.push(`${entry}: renderer ${details.reason} (${details.exitCode})`)
    console.error(entry, details)
  })
  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent('<title>Termous preload acceptance</title>')}`)
  } catch (error) { throw new Error(`${entry} 验收页面加载失败`, { cause: error }) }
  assert.equal(window.webContents.getLastWebPreferences().sandbox, sandbox)
  return window
}

async function checkTransferSelection(window, bridge) {
  // 页面即使构造了本地路径，也不能绕过真实的拖放或粘贴事件创建授权。
  for (const source of ['drop', 'clipboard']) {
    const response = await window.webContents.executeJavaScript(`window[${JSON.stringify(bridge)}].remoteFileTransfer.send(
      { generation: 'account', connection_id: 'peer', connection_generation: '1' }, ${JSON.stringify(source)}, ['/fixture.txt'])`)
    assert.deepEqual(response, { ok: false, code: 'share_file_selection_invalid' })
  }
}

async function main() {
  if (!preloads || !path.isAbsolute(preloads)) throw new Error('preload 验收需要正式产物目录的绝对路径')
  const profile = path.join(output, 'profile')
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
  await app.whenReady()
  for (const { entry, bridge, probe, channel } of sandboxPreloadEntries) {
    ipcMain.handle(channel, () => ({ fixture: entry }))
    try {
      const window = await create(entry)
      const result = await window.webContents.executeJavaScript(`window[${JSON.stringify(bridge)}][${JSON.stringify(probe)}]()`)
      assert.deepEqual(result, { fixture: entry })
      if (entry === 'remote-preload') await checkTransferSelection(window, bridge)
      window.destroy()
    } catch (error) {
      throw new Error(`${entry} 沙箱桥接验收失败`, { cause: error })
    } finally { ipcMain.removeHandler(channel) }
  }
  const window = await create('preload', false)
  await checkTransferSelection(window, 'termous')
  const trusted = event => !window.isDestroyed() && event.sender === window.webContents && event.senderFrame === event.sender.mainFrame
  let release
  let writeStarted
  let rejectWrite = false
  const started = new Promise(resolve => { writeStarted = resolve })
  const pending = new Promise(resolve => { release = resolve })
  let delay = true
  // 独立的 Electron profile 不隔离系统剪贴板。构建时只替换存储，仍经过正式 preload 和主进程 IPC。
  assert.equal(typeof clipboard.readText, 'function')
  assert.equal(typeof clipboard.writeText, 'function')
  let storedText = ''
  const textClipboard = {
    readText: async () => nativeClipboard ? clipboard.readText() : storedText,
    writeText: async text => {
      if (rejectWrite) throw new Error('native_clipboard_fixture_failed')
      if (delay) { writeStarted(); await pending; delay = false }
      if (nativeClipboard) await clipboard.writeText(text)
      else storedText = text
    },
  }
  const disposeText = registerTextClipboardIPC({ ipcMain, clipboard: textClipboard, trusted })
  let disposeStartup = () => {}
  try {
    const text = 'Termous 升级验收\n🙂'.repeat(1024)
    await window.webContents.executeJavaScript(`window.finished = false; window.writing = window.termous.clipboard.writeText(${JSON.stringify(text)}).then(value => { window.finished = true; return value }); true`)
    await started
    assert.equal(await window.webContents.executeJavaScript('window.finished'), false)
    release()
    assert.equal(await window.webContents.executeJavaScript('window.writing'), true)
    assertClipboardText(await window.webContents.executeJavaScript('window.termous.clipboard.readText()'), text, '长文本')
    assert.equal(await window.webContents.executeJavaScript("window.termous.clipboard.writeText('')"), true)
    assertClipboardText(await window.webContents.executeJavaScript('window.termous.clipboard.readText()'), '', '空文本')
    await assert.rejects(window.webContents.executeJavaScript('window.termous.clipboard.writeText(7)'), /TEXT_INVALID/)
    rejectWrite = true
    await assert.rejects(window.webContents.executeJavaScript("window.termous.clipboard.writeText('fixture')"), /native_clipboard_fixture_failed/)
    rejectWrite = false
    const untrusted = await create('preload', false)
    await assert.rejects(untrusted.webContents.executeJavaScript('window.termous.clipboard.readText()'), /SENDER_INVALID/)
    await assert.rejects(untrusted.webContents.executeJavaScript("window.termous.clipboard.writeText('fixture')"), /SENDER_INVALID/)
    untrusted.destroy()
    const splash = await create('startup-preload')
    disposeStartup = registerStartupIPC({
      ipcMain, clipboard: textClipboard, isTrustedMain: trusted,
      isTrustedSplash: event => !splash.isDestroyed() && event.sender === splash.webContents && event.senderFrame === event.sender.mainFrame,
      getState: () => ({ fixture: true }), presented() {}, diagnostics: () => 'Termous startup acceptance',
      openLogs: async () => {}, exit: async () => {},
    })
    await splash.webContents.executeJavaScript('window.termousStartupBridge.copyDiagnostics()')
    assertClipboardText(await textClipboard.readText(), 'Termous startup acceptance', '启动诊断')
    rejectWrite = true
    await assert.rejects(splash.webContents.executeJavaScript('window.termousStartupBridge.copyDiagnostics()'), /native_clipboard_fixture_failed/)
    assert.equal(await window.webContents.executeJavaScript('window.termous.diagnostics.copyStartupDiagnostics()'), false)
    assert.deepEqual(failures, [])
    console.log(JSON.stringify({ passed: true, electron: process.versions.electron, node: process.versions.node,
      sandbox_preloads: sandboxPreloadEntries.length, os_sandbox: !app.commandLine.hasSwitch('no-sandbox'),
      native_text_clipboard: nativeClipboard, fixture_clipboard: !nativeClipboard, startup_diagnostics: true, owned_ipc: true }))
  } finally { disposeStartup(); disposeText() }
}

void main().then(() => {
  for (const window of windows) if (!window.isDestroyed()) window.destroy()
  app.exit(0)
}, error => { console.error(error); app.exit(1) })
