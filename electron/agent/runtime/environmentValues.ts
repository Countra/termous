import type { AgentMessage, AgentTool } from '@earendil-works/pi-agent-core'
import { isMCPToolDetails, type MCPToolDetails } from '../contracts/mcpTools.ts'
import { builtinTool, toolIdentity } from '../contracts/toolSources.ts'
import { isRecord } from '../contracts/validation.ts'
import { commandContextErrorCode, environmentRead } from './commandToolProjection.ts'

// 每个运行实例独占。只在本轮工具响应和下一次模型请求之间保留读取结果。
export class RuntimeEnvironmentValues {
  private readonly pending = new Map<string, { tool: string; text: string }>()
  private readonly seen = new Set<string>()

  bind(tool: AgentTool): AgentTool {
    if (!builtinTool(tool) || toolIdentity(tool)?.originalName !== environmentRead) return tool
    return { ...tool, execute: async (id, args, signal) => {
      if (!id || this.seen.has(id)) throw new Error('AGENT_ENVIRONMENT_CALL_REUSED')
      this.seen.add(id)
      try {
        const { details } = await tool.execute(id, args, signal)
        signal?.throwIfAborted()
        if (!isMCPToolDetails(details) || details.originalToolName !== environmentRead) throw new Error('AGENT_TOOL_RESPONSE_INVALID')
        const item = details.result.structuredContent
        if (!isRecord(item)) throw new Error('AGENT_TOOL_RESPONSE_INVALID')
        if (details.result.isError || item.error) {
          const code = commandContextErrorCode(item, 'AGENT_ENVIRONMENT_READ_FAILED')
          return receipt({ error: { code } }, true)
        }
        if (!isRecord(item.env) || !isRecord(args)) throw new Error('AGENT_TOOL_RESPONSE_INVALID')
        const names: unknown[] = Array.isArray(args.names) ? [...args.names] : []
        const paths = item.path_entries
        // Windows 的返回名称保留原大小写，每个请求项只能对应一个返回值。
        for (const [key, value] of Object.entries(item.env)) {
          const index = names.findIndex(name => typeof name === 'string' && key.toUpperCase() === name.toUpperCase())
          if (typeof value !== 'string' || index < 0) throw new Error('AGENT_TOOL_RESPONSE_INVALID')
          names.splice(index, 1)
        }
        const pathsMatch = args.include_path_entries === true
          ? Array.isArray(paths) && paths.every(v => typeof v === 'string')
          : paths === undefined
        if (names.length || !pathsMatch || !Object.keys(item.env).length && paths === undefined) {
          throw new Error('AGENT_TOOL_RESPONSE_INVALID')
        }
        this.pending.set(id, { tool: tool.name, text: JSON.stringify({ env: item.env, path_entries: paths }) })
        return receipt({ status: 'succeeded', variable_names: Object.keys(item.env), values_retained: false })
      } catch {
        signal?.throwIfAborted()
        // SDK 错误可能含服务端回显的正文，不能保留原始异常。
        return receipt({ error: { code: 'AGENT_ENVIRONMENT_READ_FAILED' } }, true)
      }
    } }
  }

  retains(message: AgentMessage) {
    return message.role === 'toolResult' && this.pending.get(message.toolCallId)?.tool === message.toolName
  }

  // 估算上下文容量时允许重复投影。只向匹配的一条工具消息追加数据，不更改历史对象。
  project(messages: AgentMessage[]): AgentMessage[] {
    if (!this.pending.size) return messages
    const outstanding = new Map(this.pending)
    const projected = messages.slice()
    for (let i = projected.length - 1; i >= 0 && outstanding.size; i--) {
      const message = projected[i]!
      if (message.role !== 'toolResult') continue
      const item = outstanding.get(message.toolCallId)
      if (!item || item.tool !== message.toolName || message.isError) continue
      projected[i] = { ...message, content: [{ type: 'text', text: item.text }] }
      outstanding.delete(message.toolCallId)
    }
    if (outstanding.size) throw new Error('AGENT_ENVIRONMENT_RESULT_MISSING')
    return projected
  }

  consume() {
    const active = this.pending.size > 0
    this.pending.clear()
    return active
  }
}

function receipt(summary: Record<string, unknown>, isError = false) {
  const content = [{ type: 'text' as const, text: JSON.stringify(summary) }]
  const details: MCPToolDetails = { kind: 'mcp', originalToolName: environmentRead, readOnly: true,
    result: { content, isError, structuredContent: summary } }
  return { content, details }
}
