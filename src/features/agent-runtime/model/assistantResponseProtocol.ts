import type { AgentAssistantResponse } from '#entities/agent'

// 公开回复事件不接受提供商签名，防止私有持久化合同穿透到展示层。
export function decodeAssistantResponse(value: unknown): AgentAssistantResponse {
  const invalid = () => { throw new Error('AGENT_ASSISTANT_RESPONSE_INVALID') }
  const object = (input: unknown, keys: string[]): Record<string, unknown> => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key))) return invalid()
    return input as Record<string, unknown>
  }
  const id = (input: unknown): string => typeof input === 'string' && input.trim() && input.length <= 128 ? input : invalid()
  const source = object(value, ['id', 'assistant_message_id', 'stop_reason', 'parts'])
  const stop = source.stop_reason
  if (typeof stop !== 'string' || !['stop', 'length', 'tool_use', 'error', 'aborted', 'deferred'].includes(stop) || !Array.isArray(source.parts)) return invalid()
  const seen = new Set<string>()
  const parts = source.parts.map((input): AgentAssistantResponse['parts'][number] => {
    const part = object(input, ['part_id', 'kind', 'phase'])
    const partID = id(part.part_id)
    if (seen.has(partID) || typeof part.kind !== 'string' || !['text', 'reasoning', 'tool_call'].includes(part.kind)) return invalid()
    seen.add(partID)
    if (part.phase !== undefined && (part.kind !== 'text' || typeof part.phase !== 'string' || !['commentary', 'final_answer'].includes(part.phase))) return invalid()
    return { part_id: partID, kind: part.kind as AgentAssistantResponse['parts'][number]['kind'], ...(part.phase ? { phase: part.phase as 'commentary' | 'final_answer' } : {}) }
  })
  return { id: id(source.id), assistant_message_id: id(source.assistant_message_id), stop_reason: stop as AgentAssistantResponse['stop_reason'], parts }
}
