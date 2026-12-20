import { randomUUID } from 'node:crypto'
import { dialog, type BrowserWindow, type WebFrameMain } from 'electron'
import { remoteDisconnectChannels, remoteDisconnectLabels, type AppLanguage, type RemoteDisconnectPromptData, type RemoteDisconnectPromptMessage } from '#common/contracts'

const presentationTimeoutMs = 1500

interface PendingPrompt {
  id: string
  frame: WebFrameMain
  presented(): void
  finish(confirmed: boolean | null): void
}

function send(frame: WebFrameMain, message: RemoteDisconnectPromptMessage) {
  try {
    if (frame.isDestroyed() || frame.detached) return false
    frame.send(remoteDisconnectChannels.prompt, message)
    return true
  } catch {
    // 渲染帧可能在发送前刚卸载。
    return false
  }
}

export class RemoteDisconnectPrompt {
  private pending?: PendingPrompt

  constructor(private readonly window: BrowserWindow) {}

  cancel() {
    this.pending?.finish(false)
  }

  reply(frame: WebFrameMain | null, id: unknown, value: unknown) {
    const current = this.pending
    if (!current || current.id !== id || current.frame !== frame) return
    if (value === 'presented') current.presented()
    else if (value === 'confirm' || value === 'cancel') current.finish(value === 'confirm')
  }

  async ask(prompt: RemoteDisconnectPromptData, language: AppLanguage) {
    const confirmed = await this.askInRenderer(prompt)
    if (confirmed !== null) return confirmed
    if (this.window.isDestroyed()) return false
    const labels = remoteDisconnectLabels(language, prompt)
    const answer = await dialog.showMessageBox(this.window, {
      type: 'question', title: 'Termous',
      message: labels.title, detail: `${labels.warning}\n\n${labels.detail}`,
      buttons: [labels.cancel, labels.confirm], defaultId: 0, cancelId: 0, noLink: true,
    })
    return answer.response === 1
  }

  private askInRenderer(prompt: RemoteDisconnectPromptData): Promise<boolean | null> {
    const target = this.window
    if (target.isDestroyed()) return Promise.resolve(false)
    const contents = target.webContents
    if (contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame()) return Promise.resolve(null)
    const frame = contents.mainFrame
    if (!frame) return Promise.resolve(null)
    const id = randomUUID()

    return new Promise(resolve => {
      const unavailable = () => finish(null)
      const closed = () => finish(false)
      const navigation = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
        if (event.isMainFrame && !event.isSameDocument) unavailable()
      }
      const timer = setTimeout(unavailable, presentationTimeoutMs)
      const finish = (confirmed: boolean | null) => {
        if (this.pending?.id !== id) return
        this.pending = undefined
        clearTimeout(timer)
        contents.removeListener('did-start-navigation', navigation)
        contents.removeListener('render-process-gone', unavailable)
        contents.removeListener('destroyed', closed)
        target.removeListener('unresponsive', unavailable)
        target.removeListener('closed', closed)
        send(frame, { id, prompt: null })
        resolve(confirmed)
      }
      // 只限制渲染确认的等待时间，界面呈现后由用户决定何时响应。
      this.pending = { id, frame, presented: () => clearTimeout(timer), finish }
      contents.on('did-start-navigation', navigation)
      contents.once('render-process-gone', unavailable)
      contents.once('destroyed', closed)
      target.once('unresponsive', unavailable)
      target.once('closed', closed)
      if (!send(frame, { id, prompt })) unavailable()
    })
  }
}
