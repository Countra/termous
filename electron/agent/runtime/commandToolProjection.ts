import { decodeCommandEnvironment } from '#common/contracts'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { ToolCall } from '@earendil-works/pi-ai'
import { isMCPToolDetails } from '../contracts/mcpTools.ts'
import { decodeMCPToolName } from '../contracts/toolNameCodec.ts'
import { isRecord } from '../contracts/validation.ts'

export const environmentRead = 'termous.environments.values.read'

export function contextTool(name: string, failed = false) {
  return name.startsWith('termous.commands.contexts.') || name === environmentRead
    || failed && name.startsWith('termous.environments.')
    || /^termous\.environments\.(?:presets|templates)(?:\.bindings)?\.(?:create|update|delete)$/u.test(name)
}

// 只投影写入事件流的副本。活动 Run 内的 SDK 仍需原始标识和参数才能使用临时环境。
export function commandArguments(name: string, args: unknown) {
  if (name.startsWith('termous.environments.')) {
    if (!isRecord(args)) return {}
    const fields = ['id', 'name', 'ssh_profile_id', 'expected_revision', 'kind', 'cwd', 'shell']
    const summary = Object.fromEntries(Object.entries(args).filter(([key, value]) =>
      fields.includes(key) && (typeof value === 'string' || typeof value === 'number')))
    const keys = isRecord(args.env_set) ? Object.keys(args.env_set) : args.variable_names
    for (const [field, list] of Object.entries({ variable_names: keys, names: args.names, env_unset: args.env_unset })) {
      if (Array.isArray(list)) summary[field] = list.filter(key => typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u.test(key)).slice(0, 64)
    }
    if (args.include_path_entries === true) summary.include_path_entries = true
    return summary
  }
  if (!contextTool(name) && name !== 'termous.commands.dispatch') return args
  if (!isRecord(args)) return {}
  if (!contextTool(name)) {
    return Object.fromEntries(Object.entries(args).filter(([key, value]) =>
      key === 'session_ids' ? Array.isArray(value) && value.every(id => typeof id === 'string')
        : ['client_request_id', 'command', 'execution_mode'].includes(key) && typeof value === 'string'))
  }
  const fields = ['session_id', 'client_request_id', 'preset_id', 'expected_revision', 'cwd', 'shell']
  const summary = Object.fromEntries(Object.entries(args).filter(([key, value]) =>
    fields.includes(key) && (typeof value === 'string' || typeof value === 'number')))
  if (isRecord(args.env)) summary.variable_names = Object.keys(args.env).filter(key => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key))
  return summary
}

// 仅保留受管工具的错误分类。错误正文、诊断和自动恢复参数可能回显变量值。
export function commandContextErrorCode(value: unknown, fallback = 'AGENT_TOOL_FAILED') {
  const code = isRecord(value) && isRecord(value.error) ? value.error.code : undefined
  return typeof code === 'string' && /^(?:AGENT|MCP|COMMAND)_[A-Z0-9_]{1,72}$/u.test(code) ? code : fallback
}

function commandContextFailure(value: unknown) {
  const code = commandContextErrorCode(value)
  const uncertain = code === 'AGENT_TOOL_DELIVERY_UNCONFIRMED' || code === 'MCP_OPERATION_UNCERTAIN'
  return { status: uncertain ? 'unknown' : 'failed', error: { code } }
}

export function commandContextResult(value: unknown, failed: boolean) {
  if (failed) return commandContextFailure(value)
  if (isRecord(value) && typeof value.id === 'string' && Number.isSafeInteger(value.revision)) {
    return { status: 'succeeded', id: value.id, revision: value.revision, deleted: value.deleted === true, unchanged: value.unchanged === true }
  }
  const source = isRecord(value) && isRecord(value.context) ? value.context : value
  if (isRecord(source)) {
    try {
      return { status: 'succeeded', ...decodeCommandEnvironment(source) }
    } catch {
      // 协议不匹配时只记录状态，不回退到原始文本或异常详情。
    }
  }
  return { status: 'succeeded' }
}

// SDK 运行历史也会送入摘要生成和检查点。仅修改历史副本，原始调用仍交给工具执行。
export function environmentHistory(message: AgentMessage): AgentMessage {
  if (message.role === 'assistant') {
    let changed = false
    const content = message.content.map(part => {
      if (part.type !== 'toolCall') return part
      const name = decodeMCPToolName(part.name) ?? part.name
      if (!name.startsWith('termous.environments.') && name !== 'termous.commands.contexts.create') return part
      changed = true
      return { ...part, arguments: commandArguments(name, part.arguments) as ToolCall['arguments'],
        ...(part.argumentsError ? { argumentsError: '执行环境参数无效' } : {}) }
    })
    return changed ? { ...message, content } : message
  }
  if (message.role === 'toolResult' && message.isError) {
    const name = decodeMCPToolName(message.toolName) ?? message.toolName
    if (contextTool(name, true)) {
      // SDK 参数校验错误和异常可能含原始请求体，结构化错误只保留分类。
      const details = isMCPToolDetails(message.details) ? message.details : undefined
      const failure = commandContextFailure(details?.result.structuredContent)
      const content = [{ type: 'text' as const, text: JSON.stringify(failure) }]
      return { ...message, content, details: details && { kind: 'mcp', originalToolName: name,
        result: { content, isError: true, structuredContent: failure } } }
    }
  }
  return message
}
