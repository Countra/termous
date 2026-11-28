import type { AgentMessage, AgentRun } from '#entities/agent'
import { AgentConversationReader, conversationMessages } from '#features/agent-runtime'
import type { AgentWorkspaceMessage } from '#widgets/agent-workspace'
import { maxAgentMessageRequestUsage } from '#common/contracts'

// 片段仍使用已有消息投影；分组只保存身份和片段 ID，独立窗口可继续按片段传输。
export function projectConversationMessages(reader: AgentConversationReader, sessionId: string | undefined, raw: AgentMessage[], runs: Record<string, AgentRun>, project: (messages: AgentMessage[]) => AgentWorkspaceMessage[]) {
  const window = sessionId ? reader.window(sessionId) : undefined
  if (!reader.supported || !window) return project(raw)
  const items = window.items
  const combined = conversationMessages(items, window.historical ? [] : raw, runs).map(message => {
    const entry = items.find(item => item.message.id === message.id)
    if (entry?.content.scope !== 'final_answer' || message !== entry.message) return message
    const cache = reader.process(message.id)
    const process = cache?.active ? cache.items[0]?.message : undefined
    return process ? { ...message, parts: [...process.parts, ...message.parts].sort((a, b) => a.sequence - b.sequence),
      progress: process.progress, retries: process.retries, compactions: process.compactions,
      image_sources: [...(process.image_sources ?? []), ...(message.image_sources ?? [])],
      request_usage: [...new Map([...(process.request_usage ?? []), ...(message.request_usage ?? [])].map(value => [value.request_index, value])).values()]
        .sort((a, b) => a.request_index - b.request_index).slice(-maxAgentMessageRequestUsage) } : message
  })
  return project(combined).map(message => {
    const entry = items.find(item => item.message.id === message.id)
    const run = entry?.content.run_id ? runs[entry.content.run_id] : undefined
    if (entry?.content.scope !== 'final_answer' || run && (run.generation !== entry.content.generation || run.revision > entry.content.run_revision!)) return message
    const process = reader.process(message.id)
    return { ...message, process: { identity: `${entry.content.run_id}:${entry.content.generation}:${entry.content.response_id}`,
      finalPartIds: entry.message.parts.map(part => part.id), hasProcess: entry.content.has_process,
      incomplete: entry.content.stop_reason === 'length', loaded: Boolean(process?.active && process.pages.length), cached: Boolean(process?.pages.length),
      loading: Boolean(process?.loading), error: process?.error,
      hasOlder: Boolean(process?.pages[0]?.has_older), hasNewer: Boolean(process?.pages[process.pages.length - 1]?.has_newer) } }
  })
}
