import type { AppLanguage } from './application'

export const remoteDisconnectChannels = {
  prompt: 'remote:disconnect-prompt',
  reply: 'remote:disconnect-prompt-reply',
} as const

export interface RemoteDisconnectPromptData {
  intent: 'close' | 'disconnect'
  activeTransfers: number | null
}

export interface RemoteDisconnectPromptMessage {
  id: string
  prompt: RemoteDisconnectPromptData | null
}

export type RemoteDisconnectReply = 'presented' | 'confirm' | 'cancel'

export interface RemoteDisconnectPromptBridge {
  subscribe(callback: (message: RemoteDisconnectPromptMessage) => void): () => void
  reply(id: string, reply: RemoteDisconnectReply): void
}

export function remoteDisconnectLabels(language: AppLanguage, { intent, activeTransfers }: RemoteDisconnectPromptData) {
  const close = intent === 'close'
  if (language === 'zh-CN') {
    return {
      title: close ? '关闭远控窗口？' : '断开远控连接？',
      warning: activeTransfers === null ? '暂时无法核对文件传输，正在进行的本机传输可能暂停。'
        : `${activeTransfers} 项使用本机文件的传输将在断开后暂停。`,
      detail: '被控设备上的会话和任务会保留。',
      cancel: close ? '取消' : '保持连接',
      confirm: close ? '关闭窗口' : '断开连接',
    }
  }
  return {
    title: close ? 'Close the remote control window?' : 'Disconnect remote control?',
    warning: activeTransfers === null ? 'Transfer status is unavailable. Active transfers using local files may pause.'
      : activeTransfers === 1 ? 'One transfer using local files will pause when you disconnect.'
        : `${activeTransfers} transfers using local files will pause when you disconnect.`,
    detail: 'Sessions and tasks on the controlled device will remain.',
    cancel: close ? 'Cancel' : 'Stay connected',
    confirm: close ? 'Close window' : 'Disconnect',
  }
}
