import type { AgentConversationPage, AgentMessage } from '#entities/agent'
import type { AgentWorkspaceGateway } from '#features/agent-runtime'
import { agentTextPartFixture } from '../../src/features/agent-runtime/model/agentRuntimeTestFixtures.ts'

// 夹具独立启用展示合同，原有独立窗口验收继续覆盖未声明能力时的时间线。
export function enableDetachedConversationFixture(gateway: AgentWorkspaceGateway, onProcessRead?: (count: number) => void) {
  let processReads = 0
  onProcessRead?.(processReads)
  const messages = gateway.messages.bind(gateway)
  const metadata = (message: AgentMessage, process = false) => ({ version: 1 as const,
    scope: message.role === 'user' ? 'full' as const : process ? 'process' as const : 'final_answer' as const,
    ...(message.role === 'assistant' ? { run_id: `run-${message.id}`, generation: 1, run_revision: 2, response_id: `reply-${message.id}`, stop_reason: 'stop' as const } : {}),
    has_process: message.role === 'assistant' })
  Object.assign(gateway, { conversationSupported: true })
  gateway.conversation = async (sessionId, options = {}): Promise<AgentConversationPage> => {
    const page = await messages(sessionId)
    options.signal?.throwIfAborted()
    return { items: page.items.filter(message => !options.messageId || message.id === options.messageId).map(message => ({
      message: { ...message, parts: message.parts.map((part, i) => ({ ...part, message_id: message.id, sequence: 201 + i })),
        turn_usage: message.role === 'assistant' ? { run_id: `run-${message.id}`, usage: { input_tokens: 32, output_tokens: 16, cache_read_tokens: 0, cache_write_tokens: 0, reasoning_tokens: 0, total_tokens: 48, estimated: false },
          started_at: '2026-11-15T00:00:00Z', completed_at: '2026-11-15T00:01:06Z' } : undefined }, content: metadata(message),
    })), has_older: false, has_newer: false }
  }
  gateway.messageProcess = async (sessionId, messageId, options = {}): Promise<AgentConversationPage> => {
    onProcessRead?.(++processReads)
    const message = (await messages(sessionId)).items.find(item => item.id === messageId && item.role === 'assistant')
    if (!message) throw new Error('fixture_message_missing')
    await new Promise(resolve => setTimeout(resolve, 100))
    options.signal?.throwIfAborted()
    const limit = options.limit ?? 50
    const boundary = options.cursor ? Number(options.cursor) : 150
    const start = options.direction === 'after' ? boundary : Math.max(0, boundary - limit)
    const end = Math.min(150, start + limit)
    return { items: [{ message: { ...message, parts: Array.from({ length: end - start }, (_, i) => agentTextPartFixture({
      id: `process-${start + i + 1}`, message_id: message.id, sequence: start + i + 1, text: `过程记录 ${start + i + 1}：完成检查，保留观察结果。`,
    })) }, content: metadata(message, true) }], before_cursor: String(start), after_cursor: String(end), has_older: start > 0, has_newer: end < 150 }
  }
}
