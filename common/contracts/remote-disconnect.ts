import type { AppLanguage } from './application'

export const remoteDisconnectChannels = {
  prompt: 'remote:disconnect-prompt',
  reply: 'remote:disconnect-prompt-reply',
  workflowDirty: 'remote:workflow-dirty',
} as const

export interface RemoteDisconnectPromptData {
  intent: 'close' | 'disconnect'
  // 0 表示没有在传的文件，null 表示无法核对状态。
  activeTransfers: number | null
  workflowDirty: boolean
}

export interface RemoteDisconnectPromptMessage {
  id: string
  prompt: RemoteDisconnectPromptData | null
}

export type RemoteDisconnectReply = 'presented' | 'confirm' | 'cancel'

export interface RemoteDisconnectPromptBridge {
  setWorkflowDirty(dirty: boolean): void
  subscribe(callback: (message: RemoteDisconnectPromptMessage) => void): () => void
  reply(id: string, reply: RemoteDisconnectReply): void
}

export function remoteDisconnectLabels(language: AppLanguage, { intent, activeTransfers, workflowDirty }: RemoteDisconnectPromptData) {
  const close = intent === 'close'
  const discard = close && workflowDirty
  if (language === 'zh-CN') {
    const transfer = activeTransfers === null ? '暂时无法核对文件传输，正在进行的本机传输可能暂停。'
      : activeTransfers > 0 ? `${activeTransfers} 项使用本机文件的传输将在断开后暂停。` : ''
    return {
      title: close ? '关闭远控窗口？' : '断开远控连接？',
      warning: discard ? '关闭后，桌面自动化中未保存的修改将丢失。'
        : workflowDirty ? '桌面自动化有未保存的修改，建议先保存。'
        : close ? '关闭窗口会断开与这台设备的远控连接。' : '断开后，可在此窗口重新连接。',
      detail: [transfer, '被控设备上的会话会保留。'].join(''),
      cancel: close ? '取消' : '保持连接',
      confirm: discard ? '放弃修改并关闭' : close ? '关闭窗口' : '断开连接',
    }
  }
  const transfer = activeTransfers === null ? 'Transfer status is unavailable. Active transfers using local files may pause.'
    : activeTransfers === 1 ? 'One transfer using local files will pause when you disconnect.'
      : activeTransfers > 0 ? `${activeTransfers} transfers using local files will pause when you disconnect.` : ''
  return {
    title: close ? 'Close the remote control window?' : 'Disconnect remote control?',
    warning: discard ? 'Unsaved changes to your desktop workflow will be lost.'
      : workflowDirty ? 'Your desktop workflow has unsaved changes.'
      : close ? 'Closing this window disconnects remote control.' : 'You can reconnect from this window.',
    detail: [transfer, 'Sessions on the remote device will remain open.'].filter(Boolean).join(' '),
    cancel: close ? 'Cancel' : 'Stay connected',
    confirm: discard ? 'Discard and close' : close ? 'Close window' : 'Disconnect',
  }
}
