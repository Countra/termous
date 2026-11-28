import type { WindowCloseBehavior } from './settings'

export const appExitChannels = {
  prompt: 'app-exit:prompt',
  reply: 'app-exit:reply',
  setCloseBehavior: 'app-exit:set-close-behavior',
} as const

export interface CodingAgentExitActivity {
  active: number
  pending: number
}

export type AppExitPromptData = {
  reason: 'frontend_exit' | 'application_update'
  allowMinimizeToTray: boolean
} & (
  | { kind: 'confirm'; activity: CodingAgentExitActivity; activityChanged: boolean }
  | { kind: 'check_failed' }
  | { kind: 'shutdown_failed'; detail: string }
)

export type AppExitPromptMessage =
  | { id: string; prompt: AppExitPromptData }
  | { id: string; prompt: null }

export type AppExitDecision = 'confirm' | 'cancel' | 'minimize_to_tray' | 'discard'
export type AppExitReply = AppExitDecision | 'presented'

export interface AppExitBridge {
  setCloseBehavior: (behavior: WindowCloseBehavior) => void
  onPrompt: (callback: (message: AppExitPromptMessage) => void) => () => void
  reply: (id: string, reply: AppExitReply) => void
}
