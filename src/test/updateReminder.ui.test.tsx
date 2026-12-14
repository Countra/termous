import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import type { ApplicationUpdateRuntimeOptions } from '../../electron/updateRuntime'

let directory: string
const handlers = new Map<string, (event: unknown, input?: unknown) => Promise<unknown>>()
const windows: AboutWindow[] = []
class AboutWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), {
    id: windows.length + 1, isDestroyed: () => false,
    mainFrame: { url: 'file:///app/index.html?surface=update' },
    setWindowOpenHandler: vi.fn(),
  })
  constructor() { super(); windows.push(this) }
  isDestroyed() { return false }
  isMinimized() { return false }
  show = vi.fn()
  focus = vi.fn()
  loadFile() { return Promise.resolve() }
  close() { this.emit('closed') }
  static fromWebContents() { return windows[windows.length - 1] }
}
vi.doMock('electron', () => ({
  app: { getPath: () => directory },
  BrowserWindow: AboutWindow,
  ipcMain: { handle: handlers.set.bind(handlers) },
}))
const { ApplicationUpdateRuntime } = await import('../../electron/updateRuntime')
let runtime: Awaited<ReturnType<typeof ApplicationUpdateRuntime.create>>

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59))
  directory = await mkdtemp(path.join(tmpdir(), 'termous-reminder-'))
})
afterEach(async () => {
  runtime?.dispose()
  vi.useRealTimers()
  handlers.clear()
  windows.length = 0
  await rm(directory, { recursive: true, force: true })
})

async function launch(version: string, focused: boolean, expectedPhase: 'available' | 'downloaded' = 'available') {
  const main = Object.assign(new EventEmitter(), {
    webContents: Object.assign(new EventEmitter(), { id: 100, isDestroyed: () => false }),
    isVisible: () => true, isMinimized: () => false, isDestroyed: () => false,
    isFocused: () => focused,
  }) as unknown as BrowserWindow
  runtime = await ApplicationUpdateRuntime.create({
    engine: {
      support: { supported: true }, currentVersion: '1.0.0',
      checkForUpdates: async () => ({ update_available: true, release: { version } }),
      downloadUpdate: vi.fn(), cancelDownload: vi.fn(), installUpdate: vi.fn(),
    },
    getMainWindow: () => main,
    exitCoordinator: { isApplicationExiting: () => false } as ApplicationUpdateRuntimeOptions['exitCoordinator'],
    initialLanguage: 'zh-CN', initialTheme: 'dark',
    rendererFilePath: '/app/index.html', updatePreloadPath: '/app/update.cjs',
    isTrustedMainSender: () => false, getApplicationInfo: vi.fn(),
  })
  runtime.bindMainWindow(main)
  runtime.notifyStartupReady()
  await vi.advanceTimersByTimeAsync(5000)
  await vi.waitFor(() => expect(runtime.getSnapshot().phase).toBe(expectedPhase))
  return () => { focused = true; main.emit('focus') }
}

it('仅在回到前台后打开一次，忽略版本跨启动生效且不妨碍手动打开和发现后续版本', async () => {
  const focus = await launch('1.1.0', false)
  expect(windows).toHaveLength(0)
  focus()
  expect(windows).toHaveLength(1)
  const sender = windows[0].webContents
  const dismiss = (generation: number) => handlers.get('app-update:window-close')!(
    { sender, senderFrame: sender.mainFrame }, { generation, choice: 'version' },
  )
  expect(await dismiss(0)).toBe(false)
  expect(await dismiss(runtime.getSnapshot().operation_generation)).toBe(true)
  focus()
  expect(windows).toHaveLength(1)
  runtime.dispose()
  await launch('1.1.0', true)
  expect(windows).toHaveLength(1)
  expect(runtime.getSnapshot().available_version).toBe('1.1.0')
  expect(runtime.openWindow()).toBe(true)
  expect(windows).toHaveLength(2)
  runtime.dispose()
  await launch('1.2.0', true)
  expect(windows).toHaveLength(3)
})

it('后台自动下载完成后回到前台仍能看到一次提醒', async () => {
  await launch('1.1.0', false)
  await runtime.updatePreferences({ automatic_download: true })
  runtime.dispose()
  const focus = await launch('1.2.0', false, 'downloaded')
  expect(windows).toHaveLength(0)
  focus()
  expect(windows).toHaveLength(1)
  expect(runtime.closeWindow()).toBe(true)
  focus()
  expect(windows).toHaveLength(1)
})

it('保存提醒时重新打开关于窗口，保存成功且保留新界面', async () => {
  await launch('1.1.0', true)
  const sender = windows[0].webContents
  const saved = handlers.get('app-update:window-close')!(
    { sender, senderFrame: sender.mainFrame },
    { generation: runtime.getSnapshot().operation_generation, choice: 'today' },
  )
  expect(runtime.openWindow()).toBe(true)
  expect(await saved).toBe(true)
  expect(windows).toHaveLength(1)
  expect(runtime.closeWindow()).toBe(true)
  runtime.dispose()
  await launch('1.2.0', true)
  expect(windows).toHaveLength(1)
  runtime.dispose()
  vi.setSystemTime(new Date(2027, 0, 1, 0, 1))
  await launch('1.2.0', true)
  expect(windows).toHaveLength(2)
})

it('关闭自动检查后取回焦点不会补弹旧提醒', async () => {
  const focus = await launch('1.1.0', false)
  await runtime.updatePreferences({ automatic_check: false })
  focus()
  expect(windows).toHaveLength(0)
  expect(runtime.getSnapshot().available_version).toBe('1.1.0')
})

it('更改复查间隔不会重新触发启动检查，手动打开消耗待展示提醒', async () => {
  const focus = await launch('1.1.0', false)
  const generation = runtime.getSnapshot().operation_generation
  await runtime.updatePreferences({ check_interval: 'weekly' })
  await vi.advanceTimersByTimeAsync(6000)
  expect(runtime.getSnapshot().operation_generation).toBe(generation)
  expect(runtime.openWindow()).toBe(true)
  runtime.closeWindow()
  focus()
  expect(windows).toHaveLength(1)
})
