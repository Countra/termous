import type { AgentNavigationEntry } from '#entities/agent'
import type { AgentWorkspaceGateway } from '#features/agent-runtime'
import { agentMessageFixture, agentTextPartFixture } from '../../src/features/agent-runtime/model/agentRuntimeTestFixtures.ts'

// 合成历史只用于界面和跨窗口验收，不访问真实会话或模型。
export function navigationFixture(previewDelay = 0, count = 160): Partial<AgentWorkspaceGateway> {
  const entries: AgentNavigationEntry[] = Array.from({ length: count }, (_, i) => ({ id: `nav-user-${i}`, session_id: 'session-one', sequence: i * 2 + 1,
    created_at: '2026-11-14T00:00:00Z', question: `${i + 1}. ${['查看服务器资源与服务状态，分析当前需要关注的项目', '检查部署前的依赖与网络配置，列出需要确认的步骤', '对比本次变更与历史记录，整理后续的维护建议'][i % 3]}`, truncated: false }))
  const messages = entries.flatMap((entry, i) => [
    agentMessageFixture({ id: entry.id, session_id: entry.session_id, role: 'user', status: 'completed', sequence: entry.sequence,
      parts: [agentTextPartFixture({ id: `${entry.id}-text`, text: entry.question })] }),
    agentMessageFixture({ id: `nav-assistant-${i}`, session_id: entry.session_id, status: 'completed', sequence: entry.sequence + 1,
      parts: [agentTextPartFixture({ id: `answer-${i}`, text: `### 检查结果 ${i + 1}\n\n已整理相关的检查项目。建议先确认当前服务状态，再核对最近的配置变更。\n\n- **资源**：CPU、内存和磁盘均在正常范围。\n- **网络**：保留现有连接，按需检查中继配置。\n- **维护**：完成验证后再执行发布。` })] }),
  ])
  return {
    timelineSupported: true, navigationSupported: true,
    navigation: async (sessionId, options = {}) => {
      if (sessionId !== 'session-one') return { items: [], has_older: false, has_newer: false }
      const limit = options.limit ?? 100
      const boundary = options.anchorMessageId ? entries.findIndex(entry => entry.id === options.anchorMessageId) + 1 : options.cursor ? Number(options.cursor) : entries.length
      const start = options.direction === 'after' ? boundary : Math.max(0, boundary - limit)
      const end = options.direction === 'after' ? Math.min(entries.length, start + limit) : boundary
      return { items: entries.slice(start, end), has_older: start > 0, has_newer: end < entries.length, before_cursor: String(start), after_cursor: String(end) }
    },
    navigationPreview: async (sessionId, messageId) => {
      // 延迟只用于合成界面的异步预览验收，不改变真实导航的读取行为。
      if (previewDelay > 0) await new Promise(resolve => setTimeout(resolve, previewDelay))
      return { session_id: sessionId, message_id: messageId, status: 'completed', applied: true, revision: 1,
        answer: '已整理相关检查项目。**资源与服务状态正常**，建议核对最近的配置变更，再完成网络和发布验证。较长的最终回复在预览中限制为两行，完整内容保留在正文。', truncated: false }
    },
    messages: async (sessionId, options = {}) => {
      if (sessionId !== 'session-one') return { items: [] }
      const limit = options.limit ?? 40
      const anchor = options.anchorMessageId ? messages.findIndex(message => message.id === options.anchorMessageId) : -1
      const boundary = anchor >= 0 ? anchor : options.cursor ? Number(options.cursor) : messages.length
      const forward = anchor >= 0 || options.direction === 'after'
      const start = forward ? boundary : Math.max(0, boundary - limit)
      const end = forward ? Math.min(messages.length, start + limit) : boundary
      return { items: messages.slice(start, end), has_older: start > 0, has_newer: end < messages.length,
        before_cursor: String(start), after_cursor: String(end) }
    },
  }
}
