import type { RuntimeUsage } from './runtimeUsage.ts'

export type AssistantResponseStopReason = 'stop' | 'length' | 'tool_use' | 'error' | 'aborted' | 'deferred'

export interface AssistantResponsePart {
  part_id: string
  kind: 'text' | 'reasoning' | 'tool_call'
  phase?: 'commentary' | 'final_answer'
  text_signature?: string
  thinking_signature?: string
  redacted?: boolean
  thought_signature?: string
  namespace?: string
}

export interface AssistantResponse {
  id: string
  assistant_message_id: string
  api: string
  provider: string
  model: string
  response_model?: string
  provider_response_id?: string
  timestamp_ms: number
  duration_ms?: number
  usage: RuntimeUsage
  stop_reason: AssistantResponseStopReason
  raw_stop_reason?: string
  error_message?: string
  parts: AssistantResponsePart[]
}
