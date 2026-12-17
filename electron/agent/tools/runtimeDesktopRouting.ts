import { ResourceRoutingError } from '../contracts/toolRecovery.ts'
import type { AgentTool } from '@earendil-works/pi-agent-core'
import { isMCPToolDetails, type AgentMCPConnection } from '../contracts/mcpTools.ts'
import { isRecord } from '../contracts/validation.ts'
import type { RuntimeResourceBinding } from '../contracts/resourceBindings.ts'
import type { RuntimeDesktopBinding, RuntimeWorkflowBinding } from '../contracts/runtimeDesktopBinding.ts'
import { builtinTool } from '../contracts/toolSources.ts'
import { bindRuntimeHostDesktopTools } from './runtimeHostDesktopRouting.ts'

interface DesktopSessionRoute {
  generation?: number
  ready: boolean
  revision: number
  missing?: boolean
}

interface DesktopAttachmentRoute {
  session: string
  generation: number
  usable: boolean
  revision: number
  detached?: boolean
}

// 运行内的附着身份只从本轮 MCP 成功响应建立，不接受历史消息中的 ID 充当授权链。
export function bindRuntimeDesktopTools(mcp: AgentMCPConnection, bindings: RuntimeResourceBinding[]): AgentTool[] {
  const host = bindings.find(value => value.kind === 'host_desktop')
  if (host) mcp = { ...mcp, tools: bindRuntimeHostDesktopTools(mcp, host) }
  const desktop = bindings.find((v): v is RuntimeDesktopBinding => v.kind === 'desktop_session' || v.kind === 'desktop_profile')
  const workflow = bindings.find((v): v is RuntimeWorkflowBinding => v.kind === 'desktop_workflow')
  if (!desktop && !workflow) return mcp.tools
  const sessions = new Map<string, DesktopSessionRoute>()
  const attachments = new Map<string, DesktopAttachmentRoute>()
  let revision = 0
  let retiredRevision = 0
  const remember = <T extends { revision: number }>(entries: Map<string, T>, id: string, value: T) => {
    entries.delete(id)
    entries.set(id, value)
    while (entries.size > 256) {
      const oldest = entries.keys().next().value!
      // 淘汰后仍保留全局水位，防止迟到响应重新启用已经失效的路由。
      retiredRevision = Math.max(retiredRevision, entries.get(oldest)!.revision)
      entries.delete(oldest)
    }
  }
  const expectedTarget = desktop?.kind === 'desktop_session'
    ? { session_id: desktop.session_id, connection_generation: desktop.connection_generation }
    : desktop ? { profile_id: desktop.desktop_profile_id } : {}
  const reject = (expected: Record<string, unknown>, prerequisite?: { session_id?: string }) => {
    const missing = prerequisite?.session_id && sessions.get(prerequisite.session_id)?.missing === true
    throw new ResourceRoutingError({ code: 'AGENT_RESOURCE_BINDING_MISMATCH', dispatched: false,
      message: missing ? '本轮回执已确认该会话不存在，尚未派发。get 只查询已有会话，不能恢复连接；按本轮精确目标核验现有会话及连接能力，不能使用失效的附着或更换目标。'
        : prerequisite?.session_id ? '本轮尚未取得该会话或附着的有效回执，尚未派发。先调用 required_tool 查询 required_arguments，就绪后用当前会话与代次 attach，再使用本轮返回的 attachment.id；原样重试不能补齐查询前置条件，历史附着不可复用。'
        : prerequisite ? '本轮尚未取得该 Profile 的有效附着，尚未派发。先调用 required_tool 查询 required_arguments，按本轮精确 Profile 选择会话，再用 get 核验就绪与代次后 attach；历史附着不可复用。'
        : '调用目标与本轮引用不一致，尚未派发。请按精确引用修正参数；不要重放结果未知的操作。',
      ...(Object.keys(expected).length ? { expected_arguments: expected } : {}),
      ...(missing ? { cause_code: 'REMOTE_DESKTOP_SESSION_NOT_FOUND' } : prerequisite ? {
        required_tool: prerequisite.session_id ? 'termous.desktops.get' : 'termous.desktops.list', required_arguments: prerequisite,
      } : {}) })
  }
  const knownSession = (id: unknown, generation?: unknown, needsReady = true) => {
    const value = typeof id === 'string' ? sessions.get(id) : undefined
    return value?.generation !== undefined && (!needsReady || value.ready)
      && (generation === undefined || value.generation === generation)
  }
  const knownAttachment = (id: unknown) => {
    const value = typeof id === 'string' ? attachments.get(id) : undefined
    return value !== undefined && value.usable && knownSession(value.session, value.generation)
  }
  const observeSession = (value: unknown, currentRevision: number) => {
    if (currentRevision <= retiredRevision) return
    if (!desktop || !isRecord(value) || typeof value.id !== 'string') return
    if ((sessions.get(value.id)?.revision ?? 0) > currentRevision) return
    if (value.profile_id !== desktop.desktop_profile_id || value.host_id !== desktop.host_id || value.protocol !== desktop.protocol
      || !Number.isSafeInteger(value.connection_generation) || Number(value.connection_generation) < 0
      || desktop.kind === 'desktop_session' && (value.id !== desktop.session_id || value.connection_generation !== desktop.connection_generation)) {
      remember(sessions, value.id, { ready: false, revision: currentRevision })
      return
    }
    remember(sessions, value.id, { generation: Number(value.connection_generation), revision: currentRevision,
      ready: Number(value.connection_generation) > 0 && ['ready', 'streaming', 'reattach_wait'].includes(String(value.status)) })
  }
  const observeAttachment = (value: unknown, currentRevision: number) => {
    if (currentRevision <= retiredRevision) return
    if (!isRecord(value) || typeof value.id !== 'string' || !knownSession(value.session_id, value.connection_generation, false)) return
    const previous = attachments.get(value.id)
    if (previous?.detached || (previous?.revision ?? 0) > currentRevision) return
    remember(attachments, value.id, { session: String(value.session_id), generation: Number(value.connection_generation),
      usable: !['failed', 'invalidated', 'detached'].includes(String(value.state)), revision: currentRevision })
  }
  return mcp.tools.map((tool) => {
    if (!builtinTool(tool)) return tool
    const name = mcp.originalName(tool.name) ?? ''
    if (!name.startsWith('termous.desktops.') && !name.startsWith('termous.desktop_workflows.')) return tool
    const validate = (args: unknown) => {
      if (!isRecord(args)) return
      if (workflow && name === 'termous.desktop_workflows.runs.start'
        && (args.script_id !== workflow.workflow_id || args.version !== workflow.workflow_version)) {
        reject({ script_id: workflow.workflow_id, version: workflow.workflow_version })
      }
      if (!desktop) return
      if (name === 'termous.desktops.elements.attach') reject(expectedTarget)
      if (name === 'termous.desktops.connect') {
        if (desktop.kind !== 'desktop_profile' || args.profile_id !== desktop.desktop_profile_id || args.host_id !== undefined) reject(expectedTarget)
      }
      if (name === 'termous.desktops.get' && args.session_id !== undefined
        && desktop.kind === 'desktop_session' && args.session_id !== desktop.session_id) reject(expectedTarget)
      if ((name === 'termous.desktops.attach' || name === 'termous.desktops.close')
        && !knownSession(args.session_id, args.connection_generation, name !== 'termous.desktops.close')) {
        const sessionID = desktop.kind === 'desktop_session' ? desktop.session_id
          : typeof args.session_id === 'string' && sessions.has(args.session_id) ? args.session_id : undefined
        reject(expectedTarget, sessionID ? { session_id: sessionID } : undefined)
      }
      if ('attachment_id' in args) {
        // 失效目标仍允许查询和释放本轮已有入口，清理由 Core 复验归属与控制代次。
        const ownedOnly = name === 'termous.desktops.get' || name === 'termous.desktops.detach'
          || name === 'termous.desktops.control.release' || name === 'termous.desktops.operations.get'
        const owned = typeof args.attachment_id === 'string' ? attachments.get(args.attachment_id) : undefined
        const allowed = ownedOnly ? owned !== undefined && !owned.detached : knownAttachment(args.attachment_id)
        // 未核验的附着不能用候选 ID 数组冒充 attachment_id 参数，恢复入口由查询提示说明。
        if (!allowed) reject({}, desktop.kind === 'desktop_session' ? { session_id: desktop.session_id }
          : owned ? { session_id: owned.session } : {})
      }
      if (name === 'termous.desktop_workflows.runs.start') {
        if (args.window_targets !== undefined) reject(expectedTarget)
        if (desktop.kind === 'desktop_session') {
          if (args.profile_id !== undefined || args.session_id !== desktop.session_id || args.connection_generation !== desktop.connection_generation) reject(expectedTarget)
        } else if (args.profile_id !== undefined) {
          if (args.session_id !== undefined || args.profile_id !== desktop.desktop_profile_id) reject(expectedTarget)
        } else if (!knownSession(args.session_id, args.connection_generation)) reject(expectedTarget)
      }
    }
    const parameters = name === 'termous.desktop_workflows.runs.start'
      ? restrictFields(tool.parameters, {
          ...(workflow ? { script_id: workflow.workflow_id, version: workflow.workflow_version } : {}),
          ...(desktop?.kind === 'desktop_session' ? expectedTarget : {}),
        }) : tool.parameters
    return {
      ...tool, parameters,
      ...(name === 'termous.desktops.attach' ? { description: `${tool.description} 内置 Agent 本轮必须先用 termous.desktops.get(session_id) 核验就绪与连接代次，再调用 attach；历史或启动引用不能代替本轮查询。` } : {}),
      prepareArguments: (args) => {
        const prepared = tool.prepareArguments ? tool.prepareArguments(args) : args
        validate(prepared)
        return prepared
      },
      execute: async (id, args, signal, update) => {
        validate(args)
        const currentRevision = ++revision
        // 保留已核验身份供失败或准备中的连接清理，但输入必须重新取得可用回执。
        if (isRecord(args)) {
          if (typeof args.session_id === 'string' && (name === 'termous.desktops.get' || name === 'termous.desktops.close')) {
            remember(sessions, args.session_id, { ...sessions.get(args.session_id), ready: false, revision: currentRevision })
          }
          const attachment = typeof args.attachment_id === 'string' ? attachments.get(args.attachment_id) : undefined
          if (attachment && (name === 'termous.desktops.get' || name === 'termous.desktops.detach')) {
            remember(attachments, String(args.attachment_id), { ...attachment, usable: false, revision: currentRevision })
          }
        }
        const result = await tool.execute(id, args, signal, update)
        if (!isMCPToolDetails(result.details)) return result
        const output = result.details.result.structuredContent
        // 仅明确的不存在回执改变恢复提示；未知失败不能推断资源已删除。
        if (name === 'termous.desktops.get' && isRecord(args) && typeof args.session_id === 'string'
          && isRecord(output) && isRecord(output.error) && output.error.code === 'REMOTE_DESKTOP_SESSION_NOT_FOUND'
          && (sessions.get(args.session_id)?.revision ?? 0) <= currentRevision) {
          remember(sessions, args.session_id, { ready: false, missing: true, revision: currentRevision })
        }
        if (result.details.result.isError) return result
        if (!isRecord(output) || output.error) return result
        if (name === 'termous.desktops.connect'
          || name === 'termous.desktops.get' && isRecord(args) && isRecord(output.session) && output.session.id === args.session_id) observeSession(output.session, currentRevision)
        if (isRecord(args)) {
          const attachment = isRecord(output.control) ? output.control.attachment : output.attachment
          if (isRecord(attachment) && (name === 'termous.desktops.attach'
            ? attachment.session_id === args.session_id && attachment.connection_generation === args.connection_generation
            : attachment.id === args.attachment_id)) observeAttachment(attachment, currentRevision)
        }
        if (isRecord(args) && output.completed) {
          const attachment = attachments.get(String(args.attachment_id))
          if (name === 'termous.desktops.detach' && attachment) {
            remember(attachments, String(args.attachment_id), { ...attachment, usable: false, detached: true, revision: currentRevision })
          }
          // 留下回执序号，阻止更早的查询在关闭成功后复活路由。
          if (name === 'termous.desktops.close') remember(sessions, String(args.session_id), { ready: false, revision: ++revision })
        }
        return result
      },
    }
  })
}

function restrictFields(schema: AgentTool['parameters'], values: Record<string, unknown>): AgentTool['parameters'] {
  const raw: unknown = schema
  if (!isRecord(raw) || !isRecord(raw.properties)) return schema
  const properties = { ...raw.properties }
  for (const [key, value] of Object.entries(values)) if (isRecord(properties[key])) properties[key] = { allOf: [properties[key], { const: value }] }
  return { ...schema, properties }
}
