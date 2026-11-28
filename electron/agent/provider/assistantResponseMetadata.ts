import type { AssistantMessage } from '@earendil-works/pi-ai'
import type { AssistantResponsePart } from '../contracts/assistantResponse.ts'

const syntheticResponses = new WeakMap<AssistantMessage, AssistantMessage | undefined>()

// 本地取消终态用于结束 SDK 循环，不代表另一次真实模型响应。
export function syntheticAssistantResponse(message: AssistantMessage, source?: AssistantMessage): AssistantMessage {
  syntheticResponses.set(message, source)
  return message
}

export function assistantResponseSource(message: AssistantMessage): AssistantMessage | undefined {
  return syntheticResponses.has(message) ? syntheticResponses.get(message) : message
}

export function assistantResponsePartMetadata(partID: string, content: AssistantMessage['content'][number], api: string): AssistantResponsePart {
  if (content.type === 'text') {
    const phase = api === 'openai-responses' ? responsesTextPhase(content.textSignature) : undefined
    return { part_id: partID, kind: 'text', ...(content.textSignature === undefined ? {} : { text_signature: content.textSignature }), ...(phase ? { phase } : {}) }
  }
  if (content.type === 'thinking') {
    return { part_id: partID, kind: 'reasoning', ...(content.thinkingSignature === undefined ? {} : { thinking_signature: content.thinkingSignature }), ...(content.redacted ? { redacted: true } : {}) }
  }
  return { part_id: partID, kind: 'tool_call', ...(content.thoughtSignature === undefined ? {} : { thought_signature: content.thoughtSignature }), ...(content.namespace === undefined ? {} : { namespace: content.namespace }) }
}

function responsesTextPhase(signature: string | undefined): AssistantResponsePart['phase'] {
  if (!signature) return undefined
  try {
    const value: unknown = JSON.parse(signature)
    if (value && typeof value === 'object' && 'v' in value && value.v === 1 && 'id' in value && typeof value.id === 'string' && value.id && 'phase' in value) {
      if (value.phase === 'commentary' || value.phase === 'final_answer') return value.phase
    }
  } catch {
    // 旧签名和其他不透明格式仍完整保存，不根据字符串内容猜测阶段。
  }
  return undefined
}
