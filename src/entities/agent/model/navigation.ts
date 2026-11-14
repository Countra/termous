export interface AgentNavigationEntry {
  id: string
  session_id: string
  sequence: number
  created_at: string
  question: string
  truncated: boolean
}

export interface AgentNavigationPage {
  items: AgentNavigationEntry[]
  before_cursor?: string
  after_cursor?: string
  has_older: boolean
  has_newer: boolean
}

export interface AgentNavigationPreview {
  response_id?: string
  response_stop_reason?: 'stop' | 'length'
  session_id: string
  message_id: string
  assistant_message_id?: string
  run_id?: string
  revision: number
  status: import('./types.ts').AgentRunStatus
  applied: boolean
  answer: string
  truncated: boolean
}

export interface AgentNavigationOptions {
  cursor?: string
  direction?: 'before' | 'after'
  anchorMessageId?: string
  limit?: number
  signal?: AbortSignal
}

export interface AgentNavigationTarget { message_id: string; request_id: string }
