import type { AgentToolResult } from '@earendil-works/pi-agent-core'
import { isMCPToolDetails } from '../../contracts/mcpTools.ts'
import { isRecord, validOpaqueIdentifier } from '../../contracts/validation.ts'
import { fail, PreparationStopped, type Arguments, type PreparationContext, type PreparedCall } from './contracts.ts'
import { matchesSSHContext, type SSHEnvironmentReference, type SSHEnvironmentRefs } from './sshEnvironmentRefs.ts'

function expired(): never {
  fail('AGENT_ENVIRONMENT_REF_INVALID', 'This environment reference is no longer available. No command was sent. List presets again for the same SSH session or explicitly create a new temporary context.')
}

// 先锁定引用所属的精确目标，避免无效引用触发默认选取会话或新建连接。
export function selectSSHEnvironment(refs: SSHEnvironmentRefs, args: Arguments) {
  const selected = args.environment_ref
  if (typeof selected !== 'string') expired()
  const entry = refs.get(selected)
  if (!entry) expired()
  if ('context_id' in args || 'target_contexts' in args || args.execution_mode !== undefined && args.execution_mode !== 'isolated') {
    fail('AGENT_PARAMETER_INVALID', 'Choose environment_ref alone for one isolated SSH target.')
  }
  if (args.session_ids !== undefined && (!Array.isArray(args.session_ids) || args.session_ids.length !== 1 || args.session_ids[0] !== entry.sessionID)) {
    fail('AGENT_RESOURCE_BINDING_MISMATCH', 'The environment reference belongs to a different SSH target. No command was sent.')
  }
  args.session_ids = [entry.sessionID]
  delete args.environment_ref
  return entry
}

async function createContext(ctx: PreparationContext, entry: SSHEnvironmentReference) {
  if (!entry.presetID || !entry.revision) expired()
  let result: Arguments
  try {
    result = await ctx.invoke('termous.commands.contexts.create', {
      session_id: entry.sessionID, preset_id: entry.presetID, expected_revision: entry.revision,
    }, 'ssh_context')
  } catch (error) {
    if (!(error instanceof PreparationStopped)) throw error
    const details = error.result.details
    const output = isMCPToolDetails(details) ? details.result.structuredContent : undefined
    const code = isRecord(output) && isRecord(output.error) ? output.error.code : undefined
    // 子步骤可能已经创建临时实例，主命令尚未派发，不能把两种回执丢失混为一谈。
    if (code === 'AGENT_TOOL_DELIVERY_UNCONFIRMED' || code === 'MCP_OPERATION_UNCERTAIN') {
      fail('AGENT_ENVIRONMENT_PREPARATION_UNCONFIRMED', 'The environment creation receipt was lost. No SSH command was sent.', 'user_action')
    }
    const reason = typeof code === 'string' && /^(?:AGENT|MCP|COMMAND)_[A-Z0-9_]{1,72}$/u.test(code) ? code : 'AGENT_ENVIRONMENT_PREPARATION_FAILED'
    fail(reason, 'The selected SSH environment could not be prepared. No command was sent. Verify the target and preset before trying again.', 'user_action')
  }
  if (!matchesSSHContext(result.context, entry)) {
    fail('AGENT_TOOL_RESPONSE_INVALID', 'The context receipt does not match the selected SSH session and preset version. No command was sent.', 'user_action')
  }
  return result.context.context_id
}

export async function bindSSHEnvironment(ctx: PreparationContext, refs: SSHEnvironmentRefs, entry: SSHEnvironmentReference, args: Arguments) {
  ctx.signal?.throwIfAborted()
  const id = await refs.resolve(entry, () => createContext(ctx, entry))
  ctx.signal?.throwIfAborted()
  if (!id || refs.get(entry.ref) !== entry || entry.contextID !== id) expired()
  args.context_id = id
}

function matchesTask(original: PreparedCall, task: unknown): task is Arguments & { id: string } {
  const ids = original.values.session_ids
  if (!Array.isArray(ids) || ids.length !== 1 || !isRecord(task) || !validOpaqueIdentifier(task.id)
    || task.client_request_id !== original.request_id) return false
  return Array.isArray(task.targets) && task.targets.length === 1
    && isRecord(task.targets[0]) && task.targets[0].session_id === ids[0]
}

export function rememberSSHCommand(refs: SSHEnvironmentRefs, original: PreparedCall | undefined, details: unknown) {
  if (!original || !isMCPToolDetails(details) || details.originalToolName !== original.tool_name || details.result.isError) return
  const output = details.result.structuredContent
  if (isRecord(output) && !output.error && matchesTask(original, output.task)) refs.rememberTask(original.request_id, output.task.id)
}

// 即使原调用来自相同模型参数，临时实例也可能已经释放。重入时只查原任务，绝不重建或重发。
export async function reconcileSSHCommand(ctx: PreparationContext, refs: SSHEnvironmentRefs, original: PreparedCall): Promise<AgentToolResult<unknown> | undefined> {
  const id = refs.taskID(original.request_id)
  if (!id) return
  try {
    const { task } = await ctx.invoke('termous.commands.get', { task_id: id }, 'ssh_command_receipt')
    if (refs.taskID(original.request_id) !== id || !matchesTask(original, task) || task.id !== id) return
    const content = [{ type: 'text' as const, text: JSON.stringify({ task }) }]
    return { content, details: { kind: 'mcp', originalToolName: ctx.name, result: { content, structuredContent: { task } } } }
  } catch {
    // 查询不可用不能证明原命令未发送，保留待核对状态。
    ctx.signal?.throwIfAborted()
    return undefined
  }
}
