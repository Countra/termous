import type { AgentWorkspaceGateway } from '../api/agentRuntimeGateway.ts'

// 显式复制按服务端游标读取完整正文，不使用导航预览，也不把正文长期放入回执缓存。
export async function loadAgentFinalText(gateway: Pick<AgentWorkspaceGateway, 'conversation'>, sessionId: string, messageId: string, signal?: AbortSignal) {
  if (!gateway.conversation) throw new Error('AGENT_CONVERSATION_UNAVAILABLE')
  let cursor: string | undefined, response: string | undefined
  const chunks: string[][] = []
  for (;;) {
    const page = await gateway.conversation(sessionId, { messageId, cursor, direction: cursor ? 'before' : undefined, limit: 100, signal })
    signal?.throwIfAborted()
    const item = page.items[0]
    if (!item || item.message.id !== messageId || item.message.session_id !== sessionId || item.content.scope !== 'final_answer'
      || response !== undefined && response !== item.content.response_id) throw new Error('AGENT_CONVERSATION_STALE')
    response = item.content.response_id
    chunks.unshift(item.message.parts.flatMap(part => part.kind === 'text' ? [part.text] : []))
    if (!page.has_older) break
    if (!page.before_cursor || cursor === page.before_cursor) throw new Error('AGENT_MESSAGE_CURSOR_INVALID')
    cursor = page.before_cursor
  }
  return chunks.flat().join('\n\n')
}
