import { decodeCommandEnvironment } from '#common/contracts'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import { isMCPToolDetails } from '../contracts/mcpTools.ts'
import { decodeMCPToolName } from '../contracts/toolNameCodec.ts'
import { isRecord } from '../contracts/validation.ts'
import type { SSHEnvironmentReference, SSHEnvironmentRefs } from '../tools/preparation/sshEnvironmentRefs.ts'
import { compactEnvironmentHistory } from './commandToolProjection.ts'

const list = 'termous.commands.presets.list'
const create = 'termous.commands.contexts.create'

function selection(entry: SSHEnvironmentReference) {
  return { environment_ref: entry.ref, ...(entry.recent ? { recently_succeeded: true } : {}) }
}

function receipt(message: AgentMessage) {
  if (message.role !== 'toolResult' || message.isError || !isMCPToolDetails(message.details)) return
  const name = decodeMCPToolName(message.toolName) ?? message.toolName
  if (name !== list && name !== create || message.details.originalToolName !== name) return
  const result = message.details.result
  if (!result.isError && isRecord(result.structuredContent) && !result.structuredContent.error) {
    return { name, data: result.structuredContent }
  }
}

// 仅投影可信工具在本轮真实返回的选择项。历史文本、离线配置和工具导航不能生成引用。
export function projectSSHEnvironments(messages: AgentMessage[], refs: SSHEnvironmentRefs): AgentMessage[] {
  return messages.map(message => {
    if (message.role !== 'toolResult' || !refs.tracked(message.toolCallId)) return message
    const result = receipt(message)
    if (!result) return message
    const entries = refs.forCall(message.toolCallId)
    // 新目录已取代旧结果，或实例已失效。不能退回包含旧上下文标识的原文。
    if (!entries.length) return compactEnvironmentHistory(message)
    const { name, data } = result
    let projected
    try {
      if (name === list && Array.isArray(data.items)) {
        const byID = new Map(entries.map(entry => [entry.presetID, entry]))
        projected = { session_id: entries[0]!.sessionID, items: data.items.map(item => {
          const safe = decodeCommandEnvironment(item)
          const entry = safe?.preset_id && byID.get(safe.preset_id)
          return entry && entry.revision === safe?.revision ? { ...safe, ...selection(entry) } : safe
        }) }
      } else if (name === create && isRecord(data.context)) {
        const context = data.context
        const entry = entries.find(item => item.contextID === context.context_id && item.sessionID === context.session_id
          && item.presetID === context.preset_id && item.revision === context.revision)
        if (!entry) return compactEnvironmentHistory(message)
        // 显式创建仍需保留当前请求的原生 ID，供批量命令和主动关闭使用。
        projected = { context: { ...decodeCommandEnvironment(context), session_id: entry.sessionID, context_id: entry.contextID, ...selection(entry) } }
      }
    } catch {
      // 非法摘要不参与选择，也不把未校验的原文重新拼入投影。
      projected = { error: { code: 'AGENT_TOOL_RESPONSE_INVALID' } }
    }
    if (!projected) return message
    const navigation = message.content.slice(1).filter(part => part.type === 'text' && part.text.startsWith('{"tool_navigation":'))
    return { ...message, details: undefined, content: [{ type: 'text', text: JSON.stringify(projected) }, ...navigation] }
  })
}

// 压缩后只补充当前查询和仍可复用的环境，避免把整个目录带回后续请求。
export function sshEnvironmentReminder(messages: AgentMessage[], refs: SSHEnvironmentRefs) {
  // 列表刚返回就触发压缩时，模型还没看到候选。仅在紧接的请求补回本次查询的可选项。
  const last = messages[messages.length - 1]
  const choices = last?.role === 'toolResult' && !last.isError && !last.details
    && (decodeMCPToolName(last.toolName) ?? last.toolName) === list ? refs.forCall(last.toolCallId) : []
  const active = refs.active().filter(entry => entry.contextID || entry.recent).reverse()
  if (!active.length && !choices.length) return ''
  const visible = new Set<string>()
  for (const message of messages) {
    if (message.role === 'toolResult' && receipt(message)) {
      for (const entry of refs.forCall(message.toolCallId)) visible.add(entry.ref)
    }
  }
  const items = []
  let text = ''
  for (const entry of [...choices.slice(0, 4), ...active.filter(e => e.contextID), ...active.filter(e => !e.contextID)]) {
    if (visible.has(entry.ref)) continue
    const item = { ...selection(entry), session_id: entry.sessionID, name: entry.name, revision: entry.revision,
      cwd: entry.cwd, shell: entry.shell }
    const next = JSON.stringify({ ssh_environment_refs: [...items, item] })
    if (Buffer.byteLength(next) > 1024) continue
    items.push(item)
    visible.add(entry.ref)
    text = next
    if (items.length === 4) break
  }
  return text
}
