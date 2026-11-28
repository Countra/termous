import { randomUUID } from 'node:crypto'
import type { BrowserWindow, IpcMain, IpcMainEvent, WebFrameMain } from 'electron'
import {
  appExitChannels,
  type AppExitDecision,
  type AppExitPromptData,
  type AppExitPromptMessage,
  type WindowCloseBehavior,
} from '#common/contracts'

interface AppExitPromptOptions {
  ipcMain: Pick<IpcMain, 'on' | 'removeListener'>
  getWindow(): BrowserWindow | null
  isTrustedSender(event: IpcMainEvent): boolean
  isTrustedURL(url: string): boolean
  showNative(prompt: AppExitPromptData): Promise<AppExitDecision>
}

const presentationTimeoutMs = 1500

export function registerAppExitPrompt(options: AppExitPromptOptions) {
  let closeBehavior: WindowCloseBehavior = 'exit'
  let displayed: { id: string; frame: WebFrameMain } | null = null
  let pending: {
    id: string
    frame: WebFrameMain
    prompt: AppExitPromptData
    presented(): void
    finish(decision: AppExitDecision | null): void
  } | null = null

  function reply(event: IpcMainEvent, id: unknown, value: unknown) {
    const request = pending
    if (!request || request.id !== id || request.frame !== event.senderFrame || !options.isTrustedSender(event)) return
    if (value === 'presented') request.presented()
    if (value === 'confirm' || value === 'cancel'
      || (value === 'minimize_to_tray' && request.prompt.allowMinimizeToTray)
      || (value === 'discard' && request.prompt.kind === 'shutdown_failed')) {
      request.finish(value)
    }
  }

  function setCloseBehavior(event: IpcMainEvent, value: unknown) {
    if ((value === 'exit' || value === 'minimize_to_tray') && options.isTrustedSender(event)) {
      closeBehavior = value
    }
  }

  function send(frame: WebFrameMain, message: AppExitPromptMessage) {
    try {
      if (frame.isDestroyed() || frame.detached || !options.isTrustedURL(frame.url)) return false
      frame.send(appExitChannels.prompt, message)
      return true
    } catch {
      // Frame 可能在发送前刚被销毁，由调用方走原生兜底。
      return false
    }
  }

  function dismiss() {
    if (!displayed) return
    const { id, frame } = displayed
    displayed = null
    send(frame, { id, prompt: null })
  }

  function askInWindow(target: BrowserWindow, prompt: AppExitPromptData): Promise<AppExitDecision | null> {
    if (target.isDestroyed()) return Promise.resolve(null)
    const contents = target.webContents
    if (contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame()) return Promise.resolve(null)
    const frame = contents.mainFrame
    if (!frame || !options.isTrustedURL(frame.url)) return Promise.resolve(null)

    const id = randomUUID()
    return new Promise(resolve => {
      const unavailable = () => finish(null)
      const timer = setTimeout(unavailable, presentationTimeoutMs)
      const navigationStarted = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
        if (event.isMainFrame && !event.isSameDocument) unavailable()
      }
      function finish(decision: AppExitDecision | null) {
        if (pending?.id !== id) return
        pending = null
        clearTimeout(timer)
        contents.removeListener('did-start-navigation', navigationStarted)
        contents.removeListener('render-process-gone', unavailable)
        contents.removeListener('destroyed', unavailable)
        target.removeListener('unresponsive', unavailable)
        target.removeListener('closed', unavailable)
        resolve(decision)
      }
      // 超时只用于判断界面是否已呈现，用户可以停留在确认框内查看任务状态。
      pending = { id, frame, prompt, presented: () => clearTimeout(timer), finish }
      contents.on('did-start-navigation', navigationStarted)
      contents.once('render-process-gone', unavailable)
      contents.once('destroyed', unavailable)
      target.once('unresponsive', unavailable)
      target.once('closed', unavailable)
      displayed = { id, frame }
      try {
        if (target.isMinimized()) target.restore()
        target.show()
        target.focus()
        if (!send(frame, { id, prompt })) unavailable()
      } catch {
        unavailable()
      }
    })
  }

  options.ipcMain.on(appExitChannels.reply, reply)
  options.ipcMain.on(appExitChannels.setCloseBehavior, setCloseBehavior)
  return {
    closeBehavior: () => closeBehavior,
    async ask(prompt: AppExitPromptData) {
      const target = options.getWindow()
      const decision = target ? await askInWindow(target, prompt) : null
      if (decision !== null) return decision
      dismiss()
      return options.showNative(prompt)
    },
    dismiss,
    dispose() {
      options.ipcMain.removeListener(appExitChannels.reply, reply)
      options.ipcMain.removeListener(appExitChannels.setCloseBehavior, setCloseBehavior)
      pending?.finish('cancel')
      dismiss()
    },
  }
}
