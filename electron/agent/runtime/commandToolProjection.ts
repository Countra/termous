import { decodeCommandEnvironment } from '#common/contracts'
import { isRecord } from '../contracts/validation.ts'

export function contextTool(name: string) {
  return name.startsWith('termous.commands.contexts.')
}

// 只投影写入事件流的副本。活动 Run 内的 SDK 仍需原始标识和参数才能使用临时环境。
export function commandArguments(name: string, args: unknown) {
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

export function commandContextResult(value: unknown, failed: boolean) {
  if (failed) return { status: 'failed' }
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
