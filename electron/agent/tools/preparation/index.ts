import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { Compile } from 'typebox/compile'
import catalog from '../../contracts/capabilities.generated.json' with { type: 'json' }
import type { BuiltinToolAdapter } from '../../contracts/toolCapabilities.ts'
import type { AgentMCPConnection } from '../../contracts/mcpTools.ts'
import { isMCPToolDetails } from '../../contracts/mcpTools.ts'
import { isRecord } from '../../contracts/validation.ts'
import type { RuntimeResourceBinding } from '../../contracts/resourceBindings.ts'
import { body, fail, PreparationStopped, toolProperties, type Arguments, type PreparedCall, type PreparationContext } from './contracts.ts'
import { builtinSchema } from './schema.ts'
import { argumentDigest, PreparationSnapshots, preparedValues, requestIdentity, restorePreparedValues } from './identity.ts'
import { desktopAttachment, observeDesktop, prepareDesktop } from './desktop.ts'
import { prepareSSH } from './ssh.ts'
import { SSHEnvironmentRefs } from './sshEnvironmentRefs.ts'
import { bindSSHEnvironment, reconcileSSHCommand, rememberSSHCommand, selectSSHEnvironment } from './sshEnvironment.ts'
import { observeEnvironment, prepareEnvironment } from './environment.ts'
import { prepareFiles } from './files.ts'
import { observeWorkflow, prepareWorkflow } from './workflow.ts'
import { observeRevisions, prepareRevisions } from './revisions.ts'
import { isDesktopInput, reconcileDesktopAction, storedDesktopReceipt, unconfirmedDispatch } from './dispatch.ts'
import { windowElementTools, windowManagementTool } from './desktopWindow.ts'
import { builtinDescription } from './description.ts'
import { validateArguments } from './validation.ts'
import { builtinTool } from '../../contracts/toolSources.ts'
import { ResourceRoutingError } from '../../contracts/toolRecovery.ts'
import type { DesktopObservationState } from '../../contracts/desktopObservation.ts'
import { projectManagedRecovery } from '../recovery/preparation.ts'
import { prepareDesktopExecution } from './desktopBatch/query.ts'
import { observeDesktopBatch } from './desktopBatch/receipt.ts'
import { reconcileDesktopBatch } from './desktopBatch/reconcile.ts'
import { toolDescription, withToolDescription } from '../../contracts/toolDescriptions.ts'
import { desktopElementActionTool, desktopElementReceiptTool, desktopOperationTool, readDesktopElementReceipt } from '../../contracts/desktopElementTools.ts'

export interface ManagedToolOptions {
  runID: string
  generation: number
  bindings?: RuntimeResourceBinding[]
  desktop?: DesktopObservationState
  sshEnvironmentRefs?: SSHEnvironmentRefs
  registerBatchObserver?(observe: (output: Arguments) => void): void
  blocked?(name: string, args: Arguments): string | undefined
  persist(call: PreparedCall): Promise<void>
  progress?(callID: string, name: string, phase: 'preparing' | 'waiting' | 'executing'): void
  lookup(callID: string, step: string, signal?: AbortSignal): Promise<PreparedCall | undefined>
}

export function prepareBuiltinTools(mcp: AgentMCPConnection, options: ManagedToolOptions): AgentTool[] {
  const raw = new Map(mcp.tools.filter(builtinTool).map((tool) => [mcp.originalName(tool.name) ?? tool.name, tool]))
  const inspect = raw.get('termous.desktops.elements.inspect')
  const attach = raw.get('termous.desktops.attach')
  const operation = raw.get(desktopOperationTool)
  const sharedWindow = !!inspect && !!attach && 'query' in toolProperties(inspect) && 'window_ref' in toolProperties(attach)
  const unifiedReceipt = !!operation && 'operation_kind' in toolProperties(operation)
  const receiptTool = (name: string) => name === desktopElementActionTool && !unifiedReceipt
    ? desktopElementReceiptTool : desktopOperationTool
  const snapshots = new PreparationSnapshots()
  const dispatch = raw.get('termous.commands.dispatch')
  const refs = dispatch && 'context_id' in toolProperties(dispatch) && 'session_ids' in toolProperties(dispatch)
    && raw.has('termous.commands.contexts.create')
    && !options.bindings?.some(binding => (binding.kind === 'ssh_session' || binding.kind === 'ssh_profile') && binding.environment_preset_id)
    ? options.sshEnvironmentRefs ?? new SSHEnvironmentRefs() : undefined
  const dispatching = new Set<string>()
  options.registerBatchObserver?.(output => observeDesktopBatch({ read: key => snapshots.read(key), remember: (key, value) => snapshots.remember(key, value) }, output))
  const adapters = catalog.builtin.tools as Record<string, BuiltinToolAdapter>
  return mcp.tools.map((tool) => {
    if (!builtinTool(tool)) return tool
    const name = mcp.originalName(tool.name) ?? tool.name
    const declared = adapters[name]
    if (!declared) throw new Error(`AGENT_TOOL_ADAPTER_UNDECLARED: ${name}`)
    const adapter: BuiltinToolAdapter = windowElementTools.has(name) && !sharedWindow
      ? { adapter: 'identity', managed: name === desktopElementActionTool ? ['client_request_id'] : [] }
      : declared
    const schema = builtinSchema(tool, adapter, !!refs && tool === dispatch)
    const modelValidator = Compile(schema)
    const description = builtinDescription(name, toolDescription(tool).base, adapter, schema)
    return { ...withToolDescription({ ...tool }, description, 'managed'), parameters: schema, prepareArguments: undefined,
      description,
      execute: async (callID, input, signal, update) => {
        const prepared = new Map<string, PreparedCall>()
        let entered = false
        let phase = ''
        const windowCall = name === windowManagementTool || sharedWindow && windowElementTools.has(name)
        const progress = (next: 'preparing' | 'waiting' | 'executing') => {
          if (next !== phase) { phase = next; options.progress?.(callID, name, next) }
        }
        const lookup = async (id: string, step: string) => id === callID && prepared.has(step) ? prepared.get(step) : options.lookup(id, step, signal)
        const context: PreparationContext = {
          name, signal, bindings: options.bindings ?? [], desktop: options.desktop, has: (field) => field in toolProperties(tool),
          read: (key) => snapshots.read(key), remember: (key, value) => snapshots.remember(key, value), forget: (key) => snapshots.forget(key), lookup,
          invoke: async (next, args, step) => {
            progress(next === 'termous.desktops.control.acquire' ? 'waiting' : 'preparing')
            const result = await invoke(next, args, step)
            signal?.throwIfAborted()
            if (next === 'termous.sessions.get' || next === 'termous.sessions.list') refs?.observeReceipt(callID, next, args, result.details)
            const output = body(result)
            // 中间查询尚未通过业务复验，不能提前替换默认目标；成功附着才确认新的观察身份。
            if (next !== 'termous.environments.targets.check' && (!windowCall || !['termous.desktops.attach', 'termous.desktops.get'].includes(next))) {
              observe({ ...context, name: next, desktop: next === 'termous.desktops.attach' ? context.desktop : undefined }, args, output)
            }
            return output
          },
        }
        const invoke = async (target: string, input: Arguments, step: string, digest = argumentDigest(input)): Promise<AgentToolResult<unknown>> => {
          signal?.throwIfAborted()
          const next = raw.get(target)
          if (!next) fail('AGENT_PREPARATION_PERMISSION_REQUIRED', `The required tool ${target} is not available under current permissions.`, 'user_action')
          const blocked = options.blocked?.(target, input)
          if (blocked) fail('AGENT_PREPARATION_BLOCKED', blocked, 'user_action')
          let args = { ...input }
          if (target === 'termous.desktops.execute') args.wait_ms = 5000
          const properties = toolProperties(next)
          const mutating = mcp.readOnly?.(target) !== true
          if ('client_request_id' in properties && ![
              desktopOperationTool, desktopElementReceiptTool,
            'termous.desktops.executions.get', 'termous.desktops.executions.cancel',
          ].includes(target)) args.client_request_id = requestIdentity(options.runID, options.generation, callID, step)
          if (mutating) {
            const previous = await lookup(callID, step)
            if (previous) {
              if (previous.generation !== options.generation) fail('AGENT_EXECUTION_CHANGED', 'A previous execution may already have dispatched this action. Query its original receipt.', 'query_operation')
              if (previous.tool_name !== target || previous.arguments_sha256 !== digest) fail('AGENT_REQUEST_CONFLICT', 'This call identity is already bound to different parameters.')
              args = restorePreparedValues(args, previous.values)
            }
          }
          let validated: unknown
          try { validated = next.prepareArguments ? next.prepareArguments(args) : args } catch (error) {
            if (!(error instanceof ResourceRoutingError) || error.failure.dispatched) throw error
            const failure = error.failure
            fail(failure.code, failure.message, failure.required_tool
              ? { kind: 'reread', tool: failure.required_tool, arguments: failure.required_arguments }
              : 'correct_parameters', failure)
          }
          validateArguments(Compile(next.parameters), validated, `Prepared parameters do not satisfy ${target}; inspect the indicated business fields.`)
          if (mutating && !prepared.has(step)) {
            signal?.throwIfAborted()
            const record: PreparedCall = { tool_call_id: callID, tool_name: target, step, request_id: String(args.client_request_id ?? requestIdentity(options.runID, options.generation, callID, step)), arguments_sha256: digest, values: preparedValues(args), generation: options.generation }
            // 记录提交失败时禁止派发；记录只在当前调用内驻留，历史按需读取。
            await options.persist(record)
            prepared.set(step, record)
          }
          // 查询旧记录或等待准备事件落盘时也可能取消，进入实际工具前再次检查。
          signal?.throwIfAborted()
          try { return await next.execute(callID, validated, signal, update) } catch (error) {
            if (!mutating) throw error
            if (target === 'termous.desktops.execute') {
              const receipt = await reconcileDesktopBatch(raw.get('termous.desktops.executions.get'), callID, String(args.client_request_id), signal, update)
              if (receipt) return receipt
            } else if (target === desktopElementActionTool || target === windowManagementTool) {
              const receipt = await reconcileDesktopAction(raw.get(receiptTool(target)), target, unifiedReceipt, callID, args, signal, update)
              if (receipt) return receipt
            }
            return unconfirmedDispatch(target, callID, args, unifiedReceipt)
          }
        }
        try {
          validateArguments(modelValidator, input, 'The request does not match the current simplified tool schema; correct the indicated fields.')
          if (!isRecord(input)) fail('AGENT_PARAMETER_INVALID', 'The tool request must be an object.')
          const args: Arguments = { ...input }
          const digest = argumentDigest(input)
          const usesReference = tool === dispatch && 'environment_ref' in args
          if (usesReference && !refs) fail('AGENT_RESOURCE_BINDING_MISMATCH', 'Environment references are unavailable under the current SSH policy.')
          if (tool === dispatch && refs) {
            if (dispatching.has(callID)) fail('AGENT_REQUEST_CONFLICT', 'The original command is still being prepared or dispatched. Do not resend it.', 'query_operation')
            dispatching.add(callID)
            entered = true
          }
          let dispatchTool = name
          const previous = mcp.readOnly?.(name) !== true ? await lookup(callID, 'dispatch') : undefined
          if (previous) {
            if (previous.generation !== options.generation || previous.tool_name !== name || previous.arguments_sha256 !== digest) fail('AGENT_REQUEST_CONFLICT', 'This action was already prepared in another execution or with different arguments. Query its original result.', 'query_operation')
            restorePreparedValues(args, previous.values)
            if (usesReference) {
              if (refs && previous.request_id === requestIdentity(options.runID, options.generation, callID, 'dispatch')
                && mcp.readOnly?.('termous.commands.get') === true) {
                const receipt = await reconcileSSHCommand(context, refs, previous)
                if (receipt) return receipt
              }
              return unconfirmedDispatch(name, callID, { client_request_id: previous.request_id })
            }
            if (name === 'termous.desktops.attach' && args.target !== undefined) delete args.window_ref
            // 恢复记录已保存原批次标识；前端别名不能再次透传给 Core。
            if (adapter.adapter === 'desktop_execution') delete args.tool_call_id
          } else {
            switch (adapter.adapter) {
              case 'desktop': await prepareDesktop(context, args); break
              case 'desktop_execution': await prepareDesktopExecution(context, args); break
              case 'workflow': await prepareWorkflow(context, args); break
              case 'ssh': {
                const selected = usesReference && refs ? selectSSHEnvironment(refs, args) : undefined
                await prepareSSH(context, args)
                if (selected && refs) await bindSSHEnvironment(context, refs, selected, args)
                break
              }
              case 'environment': await prepareEnvironment(context, args); break
              case 'files': await prepareFiles(context, args); break
              case 'analysis':
                if (name.endsWith('.create') && args.source === undefined) args.source = { kind: 'attachment', id: (await desktopAttachment(context, {})).id }
                break
              case 'operation': {
                const original = await lookup(String(args.tool_call_id), 'dispatch')
                if (!original || !original.values.attachment_id || (!isDesktopInput(original.tool_name)
                  && original.tool_name !== desktopElementActionTool)) fail('AGENT_OPERATION_NOT_FOUND', 'No original desktop action is registered for this tool_call_id.', 'user_action')
                const stored = storedDesktopReceipt(name, original)
                if (stored) return projectManagedRecovery(stored, context, String(args.tool_call_id))
                if (original.generation !== options.generation) fail('AGENT_OPERATION_OUTCOME_UNAVAILABLE', 'The previous execution ended without a confirmed receipt. Its input authority cannot be restored. Observe the desktop without replaying the action.', 'user_action')
                args.attachment_id = original.values.attachment_id
                args.client_request_id = original.request_id
                dispatchTool = receiptTool(original.tool_name)
                if (original.tool_name === desktopElementActionTool && unifiedReceipt) args.operation_kind = 'element'
                delete args.tool_call_id
                break
              }
            }
            if (adapter.adapter !== 'environment' && name !== 'termous.commands.contexts.create') prepareRevisions(context, args)
          }
          progress('executing')
          let result: AgentToolResult<unknown>
          if (previous && name === 'termous.desktops.execute') {
            result = await reconcileDesktopBatch(raw.get('termous.desktops.executions.get'), callID, previous.request_id, signal, update) ?? unconfirmedDispatch(name, callID, args)
          } else if (previous && (name === desktopElementActionTool || name === windowManagementTool)) {
            result = storedDesktopReceipt(name, previous)
              ?? await reconcileDesktopAction(raw.get(receiptTool(name)), name, unifiedReceipt, callID, args, signal, update)
              ?? unconfirmedDispatch(name, callID, args, unifiedReceipt)
          } else {
            result = await invoke(dispatchTool, args, 'dispatch', digest)
          }
          signal?.throwIfAborted()
          if (usesReference && refs) rememberSSHCommand(refs, prepared.get('dispatch'), result.details)
          if (isMCPToolDetails(result.details) && isRecord(result.details.result.structuredContent)
            && (name === 'termous.desktops.execute' || adapter.adapter === 'desktop_execution')) observeDesktopBatch(context, result.details.result.structuredContent)
          if (isMCPToolDetails(result.details) && !result.details.result.isError && isRecord(result.details.result.structuredContent) && !result.details.result.structuredContent.error) observe(context, args, result.details.result.structuredContent)
          if (adapter.adapter === 'ssh' || adapter.adapter === 'environment' || name.startsWith('termous.commands.contexts.')) refs?.observeReceipt(callID, name, args, result.details)
          if (windowCall && isMCPToolDetails(result.details)) {
            const output = result.details.result.structuredContent
            const error = isRecord(output) && (isRecord(output.error) ? output.error.code
              : isRecord(output.operation) && output.operation.state === 'failed' ? output.operation.error_code : readDesktopElementReceipt(name, output)?.reason)
            if (error === 'desktop_generation_stale'
              && context.read('desktop:attachment')?.id === args.attachment_id) context.forget('desktop:attachment')
          }
          const projected = projectManagedRecovery(result, context, String(input.tool_call_id ?? callID), args)
          return options.desktop && ['desktop', 'analysis', 'workflow'].includes(adapter.adapter) ? options.desktop.project(projected) : projected
        } catch (error) {
          if (!(error instanceof PreparationStopped)) throw error
          const result = projectManagedRecovery(error.result, context, callID)
          const projected = isMCPToolDetails(result.details) ? { ...result, details: { ...result.details, originalToolName: name } } : result
          return options.desktop && !signal?.aborted && ['desktop', 'analysis', 'workflow'].includes(adapter.adapter) ? options.desktop.project(projected) : projected
        } finally {
          if (entered) dispatching.delete(callID)
          prepared.clear()
        }
      },
    } satisfies AgentTool
  })
}

function observe(ctx: PreparationContext, args: Arguments, output: Arguments) {
  ctx.desktop?.observe(ctx.name, args, output)
  observeDesktop(ctx, args, output)
  observeWorkflow(ctx, output)
  observeRevisions(ctx, args, output)
  observeEnvironment(ctx, args, output)
}
