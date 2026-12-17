import type { AgentMessagePart } from '#entities/agent'
import { readLocalFileResult, type AgentLocalFileResult } from '#entities/agent'
import { readWebSearchResult } from '#entities/agent'
import { decodeCommandEnvironment, type CommandEnvironmentSummary, type WebSearchResult } from '#common/contracts'

const sensitiveKey = /(?:api[_-]?key|authorization|bearer|credential|pass(?:word|phrase)?|private[_-]?key|secret|token)/i
const maximumToolDetailLength = 4_000
type Call = Extract<AgentMessagePart, { kind: 'tool_call' }>
type Result = Extract<AgentMessagePart, { kind: 'tool_result' }>

// 历史详情只使用任务回执中按目标冻结的环境，不从调用参数或当前对话绑定反推。
function commandEnvironments({ tool_name, content, is_error }: Result['tool_result']) {
  if (is_error || !['termous.commands.dispatch', 'termous.commands.get', 'termous.commands.interrupt'].includes(tool_name)
    || !Array.isArray(content)) return
  const block = content[0]
  if (!block || typeof block !== 'object' || Array.isArray(block) || block.type !== 'text'
    || typeof block.text !== 'string' || block.text.length > 512 * 1024) return
  try {
    const { task } = JSON.parse(block.text)
    if (!Array.isArray(task?.targets) || task.targets.length > 64) return
    const targets: Array<{ session: string; environment: CommandEnvironmentSummary }> = []
    for (const target of task.targets) {
      const environment = decodeCommandEnvironment(target?.environment)
      if (!environment || typeof target.session_id !== 'string' || !target.session_id) continue
      const session = typeof target.session_name === 'string' && target.session_name || target.session_id
      targets.push({ session, environment })
    }
    return targets.length ? targets : undefined
  } catch {
    // 旧回执或非结构化结果仍可查看原有详情。
    return undefined
  }
}

// 正文不可变时只脱敏和序列化一次；缓存键随分页片段回收，不持有整个会话或事件数组。
export class AgentToolDetailCache {
  private readonly values = new WeakMap<Call | Result, { result?: Result; detail: string }>()
  private readonly files = new WeakMap<Result, AgentLocalFileResult | undefined>()
  private readonly searches = new WeakMap<Result, WebSearchResult | undefined>()
  private readonly environments = new WeakMap<Result, ReturnType<typeof commandEnvironments>>()

  commandEnvironments(result: Result) {
    if (!this.environments.has(result)) this.environments.set(result, commandEnvironments(result.tool_result))
    return this.environments.get(result)
  }

  webSearch(result: Result | undefined) {
    if (!result) return undefined
    if (!this.searches.has(result)) this.searches.set(result, readWebSearchResult(result.tool_result))
    return this.searches.get(result)
  }

  localFile(result: Result | undefined) {
    if (!result) return undefined
    if (!this.files.has(result)) this.files.set(result, readLocalFileResult(result.tool_result))
    return this.files.get(result)
  }

  detail(call: Call | undefined, result: Result | undefined) {
    const key = call ?? result
    if (!key) return ''
    const cached = this.values.get(key)
    if (cached && cached.result === result) return cached.detail
    const detail = boundedToolDetail({
      ...(call ? { arguments: redactJson(call.tool_call.arguments) } : {}),
      ...(result ? { result: redactJson(result.tool_result.content) } : {}),
    })
    this.values.set(key, { result, detail })
    return detail
  }
}

function redactJson(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[truncated]'
  if (Array.isArray(value)) return value.slice(0, 64).map(item => redactJson(item, depth + 1))
  if (!value || typeof value !== 'object') return value
  const block = value as Record<string, unknown>
  if ((block.type === 'image' || block.type === 'audio') && typeof block.data === 'string') {
    return { type: block.type, mimeType: block.mimeType, data: '[二进制内容已省略]' }
  }
  return Object.fromEntries(Object.entries(block).slice(0, 128).map(([key, item]) => [
    key, sensitiveKey.test(key) ? '[redacted]' : redactJson(item, depth + 1),
  ]))
}

function boundedToolDetail(value: unknown) {
  const serialized = JSON.stringify(value, null, 2)
  return serialized.length <= maximumToolDetailLength ? serialized : `${serialized.slice(0, maximumToolDetailLength)}\n...`
}
