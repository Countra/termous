import type { AgentMessage } from './types.ts'

// 展示窗口独立于运行时消息，精简正文不能参与事件重放或原始片段合并。
export interface AgentConversationContent {
  version: 1
  scope: 'full' | 'final_answer' | 'process'
  run_id?: string
  generation?: number
  run_revision?: number
  response_id?: string
  stop_reason?: 'stop' | 'length'
  has_process: boolean
}

export interface AgentConversationItem {
  message: AgentMessage
  content: AgentConversationContent
}

export interface AgentConversationPage {
  items: AgentConversationItem[]
  before_cursor?: string
  after_cursor?: string
  has_older: boolean
  has_newer: boolean
}

export interface AgentConversationOptions {
  cursor?: string
  direction?: 'before' | 'after'
  messageId?: string
  anchorMessageId?: string
  limit?: number
  signal?: AbortSignal
}
