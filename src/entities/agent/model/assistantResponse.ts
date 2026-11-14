export interface AgentAssistantResponse {
  id: string
  assistant_message_id: string
  stop_reason: 'stop' | 'length' | 'tool_use' | 'error' | 'aborted' | 'deferred'
  parts: Array<{ part_id: string; kind: 'text' | 'reasoning' | 'tool_call'; phase?: 'commentary' | 'final_answer' }>
}
