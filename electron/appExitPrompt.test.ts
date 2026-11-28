import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import type { BrowserWindow, IpcMain, IpcMainEvent } from 'electron'
import { appExitChannels, type AppExitPromptData, type AppExitPromptMessage } from '#common/contracts'
import { registerAppExitPrompt } from './appExitPrompt.ts'

const data: AppExitPromptData = {
  kind: 'confirm', reason: 'frontend_exit', activity: { active: 1, pending: 2 },
  allowMinimizeToTray: false, activityChanged: false,
}

function fixture() {
  const ipc = new EventEmitter()
  const sent: AppExitPromptMessage[] = []
  const native: AppExitPromptData[] = []
  const frame = {
    url: 'file:///termous/index.html', detached: false, isDestroyed: () => false,
    send: (_channel: string, message: AppExitPromptMessage) => { sent.push(message) },
  }
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: frame, isDestroyed: () => false, isCrashed: () => false, isLoadingMainFrame: () => false,
  })
  const focus: string[] = []
  const window = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => false, isMinimized: () => true,
    restore: () => focus.push('restore'), show: () => focus.push('show'), focus: () => focus.push('focus'),
  })
  const sender = { senderFrame: frame } as unknown as IpcMainEvent
  const runtime = registerAppExitPrompt({
    ipcMain: ipc as unknown as IpcMain,
    getWindow: () => window as unknown as BrowserWindow,
    isTrustedSender: event => event === sender,
    isTrustedURL: url => url === frame.url,
    showNative: async prompt => { native.push(prompt); return 'cancel' },
  })
  return { ipc, runtime, sender, sent, native, contents, focus }
}

test('可呈现时唤起主窗口，用户可慢慢选择，并忽略旧 ID、其他窗口和无效选项', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ipc, runtime, sender, sent, native, focus } = fixture()
  t.after(runtime.dispose)
  const result = runtime.ask(data)
  const { id } = sent[0]
  let resolved = false
  void result.then(() => { resolved = true })
  ipc.emit(appExitChannels.reply, sender, id, 'presented')
  ipc.emit(appExitChannels.reply, sender, id, 'minimize_to_tray')
  ipc.emit(appExitChannels.reply, sender, id, 'discard')
  ipc.emit(appExitChannels.reply, sender, 'stale', 'confirm')
  ipc.emit(appExitChannels.reply, { ...sender }, id, 'confirm')
  t.mock.timers.tick(60_000)
  await Promise.resolve()
  assert.equal(resolved, false)
  ipc.emit(appExitChannels.reply, sender, id, 'cancel')
  assert.equal(await result, 'cancel')
  assert.deepEqual(focus, ['restore', 'show', 'focus'])
  assert.deepEqual(native, [])
})

test('界面未确认呈现时撤下原请求，再使用原生弹窗', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ipc, runtime, sender, sent, native } = fixture()
  t.after(runtime.dispose)
  const result = runtime.ask(data)
  const { id } = sent[0]
  t.mock.timers.tick(2_000)
  ipc.emit(appExitChannels.reply, sender, id, 'confirm')
  assert.equal(await result, 'cancel')
  assert.deepEqual(sent[1], { id, prompt: null })
  assert.deepEqual(native, [data])
})

test('主文档重载使确认失效，子框架和同文档导航保持当前确认', async t => {
  const { ipc, runtime, sender, sent, native, contents } = fixture()
  t.after(runtime.dispose)
  const result = runtime.ask(data)
  const { id } = sent[0]
  ipc.emit(appExitChannels.reply, sender, id, 'presented')
  contents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  assert.deepEqual(native, [])
  assert.equal(contents.listenerCount('did-start-navigation'), 1)
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  ipc.emit(appExitChannels.reply, sender, id, 'confirm')
  assert.equal(await result, 'cancel')
  assert.deepEqual(native, [data])
  assert.equal(contents.listenerCount('did-start-navigation'), 0)
})

test('只接受主文档同步的有效关闭偏好', t => {
  const { ipc, runtime, sender } = fixture()
  t.after(runtime.dispose)
  ipc.emit(appExitChannels.setCloseBehavior, { ...sender }, 'minimize_to_tray')
  assert.equal(runtime.closeBehavior(), 'exit')
  ipc.emit(appExitChannels.setCloseBehavior, sender, 'minimize_to_tray')
  ipc.emit(appExitChannels.setCloseBehavior, sender, 'other')
  assert.equal(runtime.closeBehavior(), 'minimize_to_tray')
})
