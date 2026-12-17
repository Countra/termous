import { isDesktopTaskReceipt } from '#common/desktop-batch'
import { decodeAssistantResponse } from './assistantResponseProtocol.ts'
import { isAgentProgressData, isHostDesktopTarget } from '#common/contracts'
import { isAgentDisplayImageMIMEType, isAgentToolImageReference, isAgentTerminalReferenceOrigin, maxAgentMessageRequestUsage } from '#common/contracts'
import {
  agentApiModes,
  agentAttachmentStates,
  agentMessagePartKinds,
  agentMessageRoles,
  agentMessageStatuses,
  agentModelReasoningControls,
  agentReasoningLevels,
  agentResourceSlot,
  agentResourceKinds,
  agentRunEventKinds,
  agentRunStatuses,
  agentQueuedTurnStates,
  agentSourceContextKinds,
  isAgentRunActive,
  type AgentApiMode,
  type AgentAttachment,
  type AgentAttachmentState,
  type AgentCompactionActivity,
  type AgentCompactionData,
  type AgentRetryActivity,
  type AgentRetryData,
  type AgentContextUsageData,
  type AgentJsonValue,
  type AgentMessage,
  type AgentQueueState,
  type AgentQueuedTurn,
  type AgentQueuedTurnMoveResult,
  type AgentMessagePage,
  type AgentMessagePart,
  type AgentMessagePartKind,
  type AgentMessageRole,
  type AgentMessageStatus,
  type AgentModelReasoningControl,
  type AgentReasoningLevel,
  type AgentRun,
  type AgentRunEvent,
  type AgentRunEventKind,
  type AgentRunEventPage,
  type AgentRunModelSnapshot,
  type AgentRunStatus,
  type AgentResourceBinding,
  type AgentMessageResource,
  type AgentResourceKind,
  type AgentSourceContext,
  type AgentSession,
  type AgentSessionGroup,
  type AgentSessionContext,
  type AgentSessionPage,
  type AgentSessionUsage,
  type AgentUsage,
} from '#entities/agent'

const maxAgentPromptBytes = 1 << 20

export type AgentWorkspaceEvent =
  | { type: 'snapshot'; revision: number; sessions: AgentSession[]; session_groups?: AgentSessionGroup[]; active_runs: AgentRun[]; queued_turns?: AgentQueuedTurn[]; queue_states?: AgentQueueState[]; queue_state?: AgentQueueState }
  | {
      type: 'upsert'
      revision: number
      session?: AgentSession
      session_group?: AgentSessionGroup
      run?: AgentRun
      message?: AgentMessage
      run_event?: AgentRunEvent
      queued_turn?: AgentQueuedTurn
      queue_state?: AgentQueueState
    }
  | { type: 'removed'; revision: number; entity: 'session' | 'session_group' | 'run' | 'message' | 'queued_turn'; id: string; session_id?: string }

export class AgentRuntimeProtocolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AgentRuntimeProtocolError'
  }
}

export function decodeAgentSession(value: unknown): AgentSession {
  const source = record(value, 'Agent 会话响应无效')
  // 旧 Core 的单引用仅在协议边界转换；应用内部始终使用集合。
  const bindings = source.resource_bindings === undefined
    ? (source.resource_binding === undefined ? [] : [source.resource_binding])
    : array(source.resource_bindings, 'Agent 资源绑定集合无效', 4)
  const resourceBindings = bindings.map(decodeAgentResourceBinding)
  unique(resourceBindings.map(({ kind }) => agentResourceSlot(kind)), 'Agent 资源绑定槽位重复')
  return {
    ...(source.origin === undefined || source.origin === '' ? {} : { origin: enumValue<'remote'>(source.origin, ['remote'], 'Agent 会话来源无效') }),
    ...(source.creator_device_id === undefined ? {} : { creator_device_id: identifier(source.creator_device_id, 'Agent 创建设备无效') }),
    id: identifier(source.id, 'Agent 会话 ID 无效'),
    title: utf8(source.title, 'Agent 会话标题无效', 200, true),
    ...(source.group_id === undefined ? {} : { group_id: identifier(source.group_id, 'Agent 会话分组 ID 无效') }),
    ...(source.pinned === undefined ? {} : { pinned: bool(source.pinned, 'Agent 会话置顶状态无效') }),
    ...(source.pin_order === undefined ? {} : { pin_order: nonNegativeInteger(source.pin_order, 'Agent 会话置顶顺序无效') }),
    ...(source.sort_order === undefined ? {} : { sort_order: nonNegativeInteger(source.sort_order, 'Agent 会话顺序无效') }),
    ...(source.last_activity_at === undefined ? {} : { last_activity_at: timestamp(source.last_activity_at, 'Agent 会话活动时间无效') }),
    model_id: identifier(source.model_id, 'Agent 会话模型 ID 无效'),
    reasoning_level: enumValue<AgentReasoningLevel>(source.reasoning_level, agentReasoningLevels, 'Agent 会话推理级别无效'),
    archived_at: optionalTimestamp(source.archived_at, 'Agent 会话归档时间无效'),
    revision: positiveInteger(source.revision, 'Agent 会话 revision 无效'),
    created_at: timestamp(source.created_at, 'Agent 会话创建时间无效'),
    updated_at: timestamp(source.updated_at, 'Agent 会话更新时间无效'),
    resource_bindings: resourceBindings,
    ...(source.independent_ssh === undefined ? {} : { independent_ssh: bool(source.independent_ssh, 'Agent SSH 执行策略无效') }),
  }
}

export function decodeAgentSessionGroup(value: unknown): AgentSessionGroup {
  const source = record(value, 'Agent 会话分组响应无效')
  const name = utf8(source.name, 'Agent 会话分组名称无效', 256)
  if (!name.trim() || Array.from(name).length > 64) throw new AgentRuntimeProtocolError('Agent 会话分组名称无效')
  return {
    id: identifier(source.id, 'Agent 会话分组 ID 无效'), name,
    sort_order: nonNegativeInteger(source.sort_order, 'Agent 会话分组顺序无效'),
    revision: positiveInteger(source.revision, 'Agent 会话分组 revision 无效'),
    created_at: timestamp(source.created_at, 'Agent 会话分组创建时间无效'),
    updated_at: timestamp(source.updated_at, 'Agent 会话分组更新时间无效'),
  }
}

export function decodeAgentSessionGroups(value: unknown): { items: AgentSessionGroup[] } {
  const source = record(value, 'Agent 会话分组列表响应无效')
  const items = array(source.items, 'Agent 会话分组列表无效').map(decodeAgentSessionGroup)
  unique(items.map(({ id }) => id), 'Agent 会话分组包含重复 ID')
  return { items }
}

export function decodeAgentSessionPins(value: unknown): { items: AgentSession[] } {
  const source = record(value, 'Agent 会话置顶列表响应无效')
  const items = array(source.items, 'Agent 会话置顶列表无效').map(decodeAgentSession)
  unique(items.map(({ id }) => id), 'Agent 会话置顶列表包含重复 ID')
  if (items.some((session) => !session.pinned || session.archived_at)) throw new AgentRuntimeProtocolError('Agent 会话置顶列表成员无效')
  return { items }
}

export function decodeAgentSessionMoveResult(value: unknown): { items: AgentSession[] } {
  const source = record(value, 'Agent 会话移动响应无效')
  const items = array(source.items, 'Agent 会话移动列表无效').map(decodeAgentSession)
  unique(items.map(({ id }) => id), 'Agent 会话移动列表包含重复 ID')
  if (items.some((session) => session.archived_at)) throw new AgentRuntimeProtocolError('Agent 会话移动包含归档成员')
  return { items }
}

export function decodeAgentResourceBinding(value: unknown): AgentResourceBinding {
  const source = record(value, 'Agent 资源绑定响应无效')
  const kind = enumValue<AgentResourceKind>(source.kind, agentResourceKinds, 'Agent 资源绑定类型无效')
  const common = { bound_at: timestamp(source.bound_at, 'Agent 资源绑定时间无效') }
  const hasPreset = source.environment_preset_id !== undefined || source.environment_preset_revision !== undefined
  if (hasPreset && kind !== 'ssh_session' && kind !== 'ssh_profile') {
    throw new AgentRuntimeProtocolError('环境预设只能绑定到 SSH 资源')
  }
  const fields = ['session_id', 'ssh_profile_id', 'ssh_profile_name', 'platform', 'file_access_profile_id', 'file_access_profile_name', 'engine',
    'desktop_profile_id', 'desktop_profile_name', 'protocol', 'connection_generation', 'workflow_id', 'workflow_name', 'workflow_version', 'desktop_target']
  const allowed = kind === 'host_desktop' ? ['desktop_target'] : kind === 'desktop_workflow' ? ['workflow_id', 'workflow_name', 'workflow_version']
    : kind === 'desktop_session' ? ['session_id', 'desktop_profile_id', 'desktop_profile_name', 'protocol', 'connection_generation']
    : kind === 'desktop_profile' ? ['desktop_profile_id', 'desktop_profile_name', 'protocol']
    : ['session_id', 'ssh_profile_id', 'ssh_profile_name', 'platform', 'file_access_profile_id', 'file_access_profile_name', 'engine']
  if (fields.some((field) => source[field] !== undefined && !allowed.includes(field))
    || kind === 'desktop_workflow' && (source.host_id !== undefined || source.host_name !== undefined && source.host_name !== '')) {
    throw new AgentRuntimeProtocolError('资源引用包含其他类型的身份')
  }
  if (kind === 'host_desktop') {
    if (!isHostDesktopTarget(source.desktop_target) || source.desktop_target.host.kind !== 'screen'
      || source.host_id !== undefined || source.host_name !== undefined && source.host_name !== '') throw new AgentRuntimeProtocolError('Agent 本机桌面身份无效')
    return { ...common, kind, desktop_target: source.desktop_target }
  }
  if (kind === 'desktop_workflow') return { ...common, kind,
    workflow_id: identifier(source.workflow_id, 'Agent 脚本 ID 无效'),
    workflow_name: utf8(source.workflow_name, 'Agent 脚本名称无效', 1_024),
    workflow_version: positiveInteger(source.workflow_version, 'Agent 脚本版本无效'),
  }
  if (kind === 'desktop_session' || kind === 'desktop_profile') {
    const desktop = { ...common,
      desktop_profile_id: identifier(source.desktop_profile_id, 'Agent 桌面配置 ID 无效'),
      desktop_profile_name: utf8(source.desktop_profile_name, 'Agent 桌面配置名称无效', 1_024),
      host_id: identifier(source.host_id, 'Agent 桌面主机 ID 无效'),
      host_name: utf8(source.host_name, 'Agent 桌面主机名称无效', 1_024),
      protocol: enumValue<'rdp' | 'vnc'>(source.protocol, ['rdp', 'vnc'], 'Agent 桌面协议无效'),
    }
    return kind === 'desktop_profile' ? { ...desktop, kind } : { ...desktop, kind,
      session_id: identifier(source.session_id, 'Agent 桌面会话 ID 无效'),
      connection_generation: positiveInteger(source.connection_generation, 'Agent 桌面连接代次无效'),
    }
  }
  if (kind === 'file_profile') {
    if (source.session_id !== undefined || source.platform !== undefined || source.ssh_profile_name !== undefined) {
      throw new AgentRuntimeProtocolError('文件引用包含 SSH 身份')
    }
    return { ...common, kind,
      file_access_profile_id: identifier(source.file_access_profile_id, 'Agent 文件 Profile ID 无效'),
      file_access_profile_name: utf8(source.file_access_profile_name, 'Agent 文件配置名称无效', 1_024),
      engine: identifier(source.engine, 'Agent 文件引擎无效'),
      host_id: optionalIdentifier(source.host_id, 'Agent 资源 Host ID 无效'),
      ssh_profile_id: optionalIdentifier(source.ssh_profile_id, 'Agent 资源 SSH Profile ID 无效'),
      host_name: optionalString(source.host_name, 'Agent 资源主机名称无效', 1_024),
    }
  }
  if (source.file_access_profile_id !== undefined || source.file_access_profile_name !== undefined
    || source.engine !== undefined) {
    throw new AgentRuntimeProtocolError('SSH 引用包含文件身份')
  }
  const sshCommon = {
    ...common,
    ...(hasPreset ? {
      environment_preset_id: identifier(source.environment_preset_id, 'Agent SSH 环境预设 ID 无效'),
      environment_preset_revision: positiveInteger(source.environment_preset_revision, 'Agent SSH 环境预设版本无效'),
    } : {}),
    platform: enumValue(source.platform, ['linux', 'windows'] as const, 'Agent 资源平台无效'),
    host_id: identifier(source.host_id, 'Agent 资源 Host ID 无效'),
    ssh_profile_id: identifier(source.ssh_profile_id, 'Agent 资源 SSH Profile ID 无效'),
    host_name: utf8(source.host_name, 'Agent 资源主机名称无效', 1_024),
  }
  if (kind === 'ssh_profile') {
    if (source.session_id !== undefined) throw new AgentRuntimeProtocolError('SSH Profile 引用包含会话身份')
    return { ...sshCommon, kind,
      ssh_profile_name: utf8(source.ssh_profile_name, 'Agent SSH Profile 名称无效', 1_024),
    }
  }
  if (source.ssh_profile_name !== undefined) throw new AgentRuntimeProtocolError('SSH 会话引用包含 Profile 展示字段')
  return { ...sshCommon, kind,
    session_id: identifier(source.session_id, 'Agent 资源 Session ID 无效'),
  }
}

export function decodeAgentSessionPage(value: unknown): AgentSessionPage {
  const source = record(value, 'Agent 会话列表响应无效')
  const items = array(source.items, 'Agent 会话列表无效', 200).map(decodeAgentSession)
  unique(items.map(({ id }) => id), 'Agent 会话列表包含重复 ID')
  return { items, next_cursor: optionalString(source.next_cursor, 'Agent 会话 cursor 无效', 4096) }
}

export function decodeAgentSessionContext(
  value: unknown,
  expectedSessionId?: string,
): AgentSessionContext {
  const source = record(value, 'Agent 会话上下文响应无效')
  const sessionId = identifier(source.session_id, 'Agent 会话上下文 Session ID 无效')
  if (expectedSessionId !== undefined && sessionId !== expectedSessionId) {
    throw new AgentRuntimeProtocolError('Agent 会话上下文归属无效')
  }
  const checkpoint = source.checkpoint === undefined
    ? undefined
    : decodeAgentContextCheckpoint(source.checkpoint)
  const usage = decodeContextUsageFields(source)
  const assessment = source.assessment === undefined ? undefined
    : enumValue(source.assessment, ['ready', 'pending'] as const, 'Agent 上下文评估状态无效')
  if (assessment === 'pending' && (usage.estimated_tokens !== 0 || usage.warning || usage.compression_available || usage.basis !== undefined
    || usage.compression_status !== undefined && usage.compression_status !== 'unknown')) {
    throw new AgentRuntimeProtocolError('Agent 待评估上下文不能包含当前模型占用结论')
  }
  const previous = source.last_snapshot === undefined ? undefined
    : record(source.last_snapshot, 'Agent 上下文参考快照无效')
  return {
    session_id: sessionId,
    ...usage,
    ...(assessment ? { assessment } : {}),
    ...(source.model_id === undefined ? {} : { model_id: identifier(source.model_id, 'Agent 上下文模型 ID 无效') }),
    ...(previous ? { last_snapshot: {
      model_id: identifier(previous.model_id, 'Agent 参考快照模型 ID 无效'),
      model_name: utf8(previous.model_name, 'Agent 参考快照模型名称无效', 200),
      estimated_tokens: nonNegativeInteger(previous.estimated_tokens, 'Agent 参考快照 Token 估算无效'),
      context_window_tokens: positiveInteger(previous.context_window_tokens, 'Agent 参考快照窗口无效'),
      ...(previous.basis === undefined ? {} : { basis: decodeContextUsageBasis(previous.basis) }),
    } } : {}),
    ...(checkpoint ? { checkpoint } : {}),
  }
}

export function decodeAgentMessagePart(value: unknown): AgentMessagePart {
  const source = record(value, 'Agent 消息片段响应无效')
  const kind = enumValue<AgentMessagePartKind>(source.kind, agentMessagePartKinds, 'Agent 消息片段类型无效')
  const base = {
    id: identifier(source.id, 'Agent 消息片段 ID 无效'),
    message_id: identifier(source.message_id, 'Agent 消息片段 Message ID 无效'),
    sequence: positiveInteger(source.sequence, 'Agent 消息片段 sequence 无效'),
    revision: positiveInteger(source.revision, 'Agent 消息片段 revision 无效'),
    created_at: timestamp(source.created_at, 'Agent 消息片段创建时间无效'),
    updated_at: timestamp(source.updated_at, 'Agent 消息片段更新时间无效'),
  }
  const content = record(source.content, 'Agent 消息片段内容无效')
  if ((kind === 'tool_result' || kind === 'task_result') && content.response_failure !== undefined) {
    throw new AgentRuntimeProtocolError('Agent 工具结果不得携带回答失败标记')
  }
  const failure = content.response_failure === undefined ? undefined
    : record(content.response_failure, 'Agent 回答失败标记无效')
  const responseFailure = failure ? { response_failure: {
    attempt_id: identifier(failure.attempt_id, 'Agent 回答失败 Attempt ID 无效'),
    error_message: utf8(failure.error_message, 'Agent 回答失败错误原文无效', 4 * 1024, true),
  } } : {}
  const branches = ['text', 'reasoning', 'tool_call', 'tool_result', 'task_result'].filter((key) => content[key] !== undefined)
  if (branches.length !== 1 || branches[0] !== kind) {
    throw new AgentRuntimeProtocolError('Agent 消息片段判别分支无效')
  }
  if (kind === 'text' || kind === 'reasoning') {
    const body = record(content[kind], `Agent ${kind} 片段无效`)
    if (kind === 'reasoning' && body.thinking_signature !== undefined) {
      throw new AgentRuntimeProtocolError('Agent 公开 reasoning 不得包含 thinking signature')
    }
    return {
      ...base,
      ...responseFailure,
      kind,
      // 与 Core 的单条输入上限一致，长上下文不能在历史恢复时被较小的展示限制拒绝。
      text: utf8(body.text, `Agent ${kind} 文本无效`, 1024 * 1024, true),
      ...(kind === 'text' && body.source_context !== undefined
        ? { source_context: decodeAgentSourceContext(body.source_context) }
        : {}),
      ...(kind === 'text' && body.resources !== undefined
        ? { resources: decodeMessageResources(body.resources) }
        : {}),
    }
  }
  const body = record(content[kind], `Agent ${kind} 片段无效`)
  if (kind === 'task_result') {
    if (!isDesktopTaskReceipt(body)) throw new AgentRuntimeProtocolError('Agent 桌面任务回执无效')
    return { ...base, kind, task_result: body }
  }
  if (kind === 'tool_call') {
    return { ...base, ...responseFailure, kind, tool_call: {
      tool_call_id: identifier(body.tool_call_id, 'Agent Tool Call ID 无效', 256),
      tool_name: utf8(body.tool_name, 'Agent Tool 名称无效', 256),
      arguments: jsonValue(body.arguments),
    } }
  }
  return { ...base, kind, tool_result: {
    tool_call_id: identifier(body.tool_call_id, 'Agent Tool Call ID 无效', 256),
    tool_name: utf8(body.tool_name, 'Agent Tool 名称无效', 256),
    content: jsonValue(body.content),
    is_error: bool(body.is_error, 'Agent Tool 结果状态无效'),
    ...(body.images === undefined ? {} : { images: decodeToolImages(body.images) }),
  } }
}

function decodeToolImages(value: unknown) {
  const images = array(value, 'Agent 工具图片列表无效').map((item: unknown) => {
    const source = record(item, 'Agent 工具图片元数据无效')
    const size = positiveInteger(source.size_bytes, 'Agent 工具图片大小无效')
    if (!isAgentDisplayImageMIMEType(source.mime_type) || size > 10 * 1024 * 1024) {
      throw new AgentRuntimeProtocolError('Agent 工具图片格式或大小无效')
    }
    return { content_index: nonNegativeInteger(source.content_index, 'Agent 工具图片索引无效'),
      mime_type: source.mime_type, size_bytes: size }
  })
  ascending(images.map((image) => image.content_index), 'Agent 工具图片索引重复或无序')
  return images
}

export function decodeAgentMessage(value: unknown): AgentMessage {
  const source = record(value, 'Agent 消息响应无效')
  const parts = array(source.parts, 'Agent 消息片段列表无效').map(decodeAgentMessagePart)
  unique(parts.map(({ id }) => id), 'Agent 消息包含重复片段 ID')
  ascending(parts.map(({ sequence }) => sequence), 'Agent 消息片段 sequence 无序')
  const id = identifier(source.id, 'Agent 消息 ID 无效')
  const sessionId = identifier(source.session_id, 'Agent 消息 Session ID 无效')
  const role = enumValue<AgentMessageRole>(source.role, agentMessageRoles, 'Agent 消息角色无效')
  if (role !== 'assistant' && parts.some((part) => part.response_failure !== undefined)) {
    throw new AgentRuntimeProtocolError('只有 Agent 回复消息可以携带回答失败标记')
  }
  const status = enumValue<AgentMessageStatus>(source.status, agentMessageStatuses, 'Agent 消息状态无效')
  const turnUsage = source.turn_usage === undefined
    ? undefined
    : decodeAgentMessageTurnUsage(source.turn_usage)
  const attachments = array(source.attachments ?? [], 'Agent 消息附件列表无效', 8)
    .map(decodeAgentAttachment)
  const compactions = source.compactions === undefined ? undefined
    : array(source.compactions, 'Agent 消息压缩记录无效').map(decodeCompactionActivity)
  if (compactions) {
    unique(compactions.map(({ compaction_id }) => compaction_id), 'Agent 消息包含重复压缩记录')
    if ((compactions.length > 0 && role !== 'assistant') || compactions.some(({ assistant_message_id }) => assistant_message_id !== id)) {
      throw new AgentRuntimeProtocolError('Agent 消息压缩记录归属无效')
    }
  }
  const progress = source.progress === undefined ? undefined : array(source.progress, '执行进展记录无效').map((value) => {
    const entry = record(value, '执行进展无效')
    if (!isAgentProgressData(entry) || entry.assistant_message_id !== id || role !== 'assistant') throw new AgentRuntimeProtocolError('执行进展归属无效')
    return { ...entry, created_at: timestamp(entry.created_at, '执行进展时间无效') }
  })
  if (progress) unique(progress.map((value) => value.pattern_id), '重复进展记录')
  const retries = source.retries === undefined ? undefined
    : array(source.retries, 'Agent 消息重试记录无效').map(decodeRetryActivity)
  if (retries) {
    unique(retries.map(({ retry_id }) => retry_id), 'Agent 消息包含重复重试记录')
    if ((retries.length > 0 && role !== 'assistant') || retries.some(({ assistant_message_id }) => assistant_message_id !== id)) {
      throw new AgentRuntimeProtocolError('Agent 消息重试记录归属无效')
    }
  }
  unique(attachments.map(({ id: attachmentId }) => attachmentId), 'Agent 消息包含重复附件 ID')
  if (parts.some(({ message_id }) => message_id !== id)) {
    throw new AgentRuntimeProtocolError('Agent 消息片段归属无效')
  }
  if (attachments.some(({ session_id }) => session_id !== sessionId)) {
    throw new AgentRuntimeProtocolError('Agent 消息附件归属无效')
  }
  if (turnUsage && role !== 'assistant') {
    throw new AgentRuntimeProtocolError('只有 Agent 回复消息可以携带本轮 Token 用量')
  }
  if (turnUsage && (status === 'pending' || status === 'streaming')) {
    throw new AgentRuntimeProtocolError('Agent 流式回复不得携带本轮 Token 用量')
  }
  return {
    id,
    ...(source.image_sources === undefined ? {} : { image_sources: decodeImageSources(source.image_sources, sessionId) }),
    session_id: sessionId,
    role,
    status,
    sequence: positiveInteger(source.sequence, 'Agent 消息 sequence 无效'),
    revision: positiveInteger(source.revision, 'Agent 消息 revision 无效'),
    created_at: timestamp(source.created_at, 'Agent 消息创建时间无效'),
    updated_at: timestamp(source.updated_at, 'Agent 消息更新时间无效'),
    parts,
    attachments,
    turn_usage: turnUsage,
    ...(source.request_usage === undefined ? {} : { request_usage: array(source.request_usage, '请求用量记录无效', maxAgentMessageRequestUsage).map(decodeRequestUsage) }),
    ...(compactions ? { compactions } : {}),
    ...(retries ? { retries } : {}),
    ...(progress ? { progress } : {}),
  }
}

function decodeImageSources(value: unknown, sessionId: string): NonNullable<AgentMessage['image_sources']> {
  return array(value, '图片引用列表无效').map(raw => {
    const item = record(raw, '图片引用无效')
    const reference = utf8(item.reference, '图片引用无效', 2048)
    if (item.session_id !== sessionId || !isAgentToolImageReference(reference) || !isAgentDisplayImageMIMEType(item.mime_type)) throw new AgentRuntimeProtocolError('图片引用归属或格式无效')
    const size = positiveInteger(item.size_bytes, '图片大小无效')
    if (size > 10 * 1024 * 1024) throw new AgentRuntimeProtocolError('图片超过限额')
    return { session_id: sessionId, reference, mime_type: item.mime_type, size_bytes: size,
      message_id: identifier(item.message_id, '图片消息无效'), part_id: identifier(item.part_id, '图片片段无效'),
      revision: positiveInteger(item.revision, '图片修订无效'), content_index: nonNegativeInteger(item.content_index, '图片索引无效') }
  })
}

export function decodeAgentAttachment(value: unknown): AgentAttachment {
  const source = record(value, 'Agent 附件响应无效')
  if (source.origin !== undefined && (source.kind !== 'text' || source.mime_type !== 'text/plain' || !isAgentTerminalReferenceOrigin(source.origin))) {
    throw new AgentRuntimeProtocolError('Agent 终端引用来源无效')
  }
  return {
    id: identifier(source.id, 'Agent 附件 ID 无效'),
    session_id: identifier(source.session_id, 'Agent 附件 Session ID 无效'),
    original_name: utf8(source.original_name, 'Agent 附件名称无效', 255),
    mime_type: utf8(source.mime_type, 'Agent 附件 MIME 无效', 128),
    kind: enumValue(source.kind, ['text', 'image'] as const, 'Agent 附件类型无效'),
    ...(source.origin ? { origin: source.origin as AgentAttachment['origin'] } : {}),
    size_bytes: positiveInteger(source.size_bytes, 'Agent 附件大小无效'),
    state: enumValue<AgentAttachmentState>(source.state, agentAttachmentStates, 'Agent 附件状态无效'),
    expires_at: optionalTimestamp(source.expires_at, 'Agent 附件过期时间无效'),
    revision: positiveInteger(source.revision, 'Agent 附件 revision 无效'),
    created_at: timestamp(source.created_at, 'Agent 附件创建时间无效'),
    updated_at: timestamp(source.updated_at, 'Agent 附件更新时间无效'),
  }
}

function decodeMessageResources(value: unknown): AgentMessageResource[] {
  const resources = array(value, 'Agent 消息关联资源无效', 4).map((value): AgentMessageResource => {
    const source = record(value, 'Agent 消息关联资源无效')
    const id = identifier(source.id, 'Agent 消息关联资源 ID 无效')
    const name = utf8(source.name, 'Agent 消息关联资源名称无效', 1_024)
    const hostName = optionalString(source.host_name, 'Agent 消息关联主机名称无效', 1_024)
    if (source.kind === 'host_desktop' ? !isHostDesktopTarget(source.desktop_target) || source.desktop_target.host.kind !== 'screen' : source.desktop_target !== undefined) {
      throw new AgentRuntimeProtocolError('Agent 消息关联桌面身份无效')
    }
    if (!/^[A-Za-z0-9_-]+$/.test(id) || name.includes('\0') || hostName?.includes('\0')) {
      throw new AgentRuntimeProtocolError('Agent 消息关联资源身份或名称无效')
    }
    return {
      kind: enumValue<AgentResourceKind>(source.kind, agentResourceKinds, 'Agent 消息关联资源类型无效'),
      ...(source.kind === 'desktop_workflow' ? { version: positiveInteger(source.version, 'Agent 脚本引用版本无效') } : {}),
      ...(isHostDesktopTarget(source.desktop_target) ? { desktop_target: source.desktop_target } : {}),
      id, name,
      ...(hostName === undefined ? {} : { host_name: hostName }),
    }
  })
  unique(resources.map(({ kind }) => agentResourceSlot(kind)), 'Agent 消息关联资源槽位重复')
  return resources
}

export function decodeAgentSourceContext(value: unknown): AgentSourceContext {
  const source = record(value, 'Agent 来源上下文无效')
  return {
    kind: enumValue(source.kind, agentSourceContextKinds, 'Agent 来源上下文类型无效'),
    entity_id: identifier(source.entity_id, 'Agent 来源实体 ID 无效'),
    title: utf8(source.title, 'Agent 来源标题无效', 200),
    summary: utf8(source.summary, 'Agent 来源摘要无效', 2_000, true),
  }
}

export function decodeAgentMessagePage(value: unknown): AgentMessagePage {
  const source = record(value, 'Agent 消息列表响应无效')
  const items = array(source.items, 'Agent 消息列表无效', 200).map(decodeAgentMessage)
  unique(items.map(({ id }) => id), 'Agent 消息列表包含重复 ID')
  unique(items.flatMap(({ turn_usage: turnUsage }) => (
    turnUsage ? [turnUsage.run_id] : []
  )), 'Agent 消息列表包含重复的本轮 Run 用量')
  ascending(items.map(({ sequence }) => sequence), 'Agent 消息 sequence 无序')
  return {
    items,
    before_cursor: optionalString(source.before_cursor, 'Agent 时间线游标无效', 512),
    after_cursor: optionalString(source.after_cursor, 'Agent 时间线游标无效', 512),
    has_older: source.has_older === true,
    has_newer: source.has_newer === true,
    next_after_sequence: optionalPositiveInteger(source.next_after_sequence, 'Agent 消息增量游标无效'),
  }
}

export function decodeAgentRun(value: unknown): AgentRun {
  const source = record(value, 'Agent Run 响应无效')
  const providerId = identifier(source.provider_id, 'Agent Run Provider ID 无效')
  const modelSnapshot = decodeModelSnapshot(source.model_snapshot)
  const reasoningLevel = enumValue<AgentReasoningLevel>(
    source.reasoning_level,
    agentReasoningLevels,
    'Agent Run 推理级别无效',
  )
  if (providerId !== modelSnapshot.provider_id) {
    throw new AgentRuntimeProtocolError('Agent Run 与模型快照的 Provider 归属不一致')
  }
  if (!modelSnapshot.supported_reasoning_levels.includes(reasoningLevel)) {
    throw new AgentRuntimeProtocolError('Agent Run 推理级别不受模型快照支持')
  }
  return {
    id: identifier(source.id, 'Agent Run ID 无效'),
    client_request_id: identifier(source.client_request_id, 'Agent Run 请求 ID 无效'),
    session_id: identifier(source.session_id, 'Agent Run Session ID 无效'),
    generation: positiveInteger(source.generation, 'Agent Run generation 无效'),
    event_sequence: nonNegativeInteger(source.event_sequence, 'Agent Run event sequence 无效'),
    status: enumValue<AgentRunStatus>(source.status, agentRunStatuses, 'Agent Run 状态无效'),
    user_message_id: identifier(source.user_message_id, 'Agent Run 用户消息 ID 无效'),
    assistant_message_id: identifier(source.assistant_message_id, 'Agent Run 回复消息 ID 无效'),
    provider_id: providerId,
    model_id: identifier(source.model_id, 'Agent Run 模型 ID 无效'),
    model_snapshot: modelSnapshot,
    reasoning_level: reasoningLevel,
    usage: decodeUsage(source.usage),
    error_code: optionalString(source.error_code, 'Agent Run 错误码无效', 256),
    error_message: optionalString(source.error_message, 'Agent Run 错误说明无效', 4096),
    revision: positiveInteger(source.revision, 'Agent Run revision 无效'),
    queued_at: timestamp(source.queued_at, 'Agent Run 排队时间无效'),
    started_at: optionalTimestamp(source.started_at, 'Agent Run 开始时间无效'),
    completed_at: optionalTimestamp(source.completed_at, 'Agent Run 完成时间无效'),
    updated_at: timestamp(source.updated_at, 'Agent Run 更新时间无效'),
  }
}

function decodeRequestUsage(value: unknown): import('#entities/agent').AgentRequestUsage {
  const source = record(value, '请求用量无效')
  return {
    ...(source.error_code === undefined ? {} : { error_code: identifier(source.error_code, '请求错误码无效', 64) }),
    ...(source.effective_tools === undefined ? {} : { effective_tools: array(source.effective_tools, '有效工具清单无效', 256).map((name) => identifier(name, '有效工具名无效', 128)) }),
    ...(source.context_fingerprint === undefined ? {} : { context_fingerprint: identifier(source.context_fingerprint, '上下文指纹无效', 64) }),
    ...(source.execution_summary_tokens === undefined ? {} : { execution_summary_tokens: nonNegativeInteger(source.execution_summary_tokens, '执行摘要规模无效') }),
    request_index: positiveInteger(source.request_index, '请求序号无效'),
    purpose: enumValue(source.purpose, ['response', 'compaction'] as const, '请求用途无效'),
    tool_count: nonNegativeInteger(source.tool_count, '工具数量无效'),
    schema_bytes: nonNegativeInteger(source.schema_bytes, '工具 Schema 大小无效'),
    schema_tokens_estimate: nonNegativeInteger(source.schema_tokens_estimate, '工具用量估算无效'),
    images: array(source.images ?? [], '请求图片尺寸无效', 256).map((value) => {
      const image = record(value, '请求图片尺寸无效')
      return { width: nonNegativeInteger(image.width, '图片宽度无效'), height: nonNegativeInteger(image.height, '图片高度无效') }
    }),
    usage: decodeUsage(source.usage), duration_ms: nonNegativeInteger(source.duration_ms, '请求耗时无效'),
    outcome: enumValue(source.outcome, ['completed', 'failed', 'cancelled'] as const, '请求状态无效'),
  }
}

export function decodeAgentRunEvent(value: unknown): AgentRunEvent {
  const source = record(value, 'Agent Run Event 响应无效')
  const kind = enumValue<AgentRunEventKind>(source.kind, agentRunEventKinds, 'Agent Run Event 类型无效')
  const base = {
    id: identifier(source.id, 'Agent Run Event ID 无效'),
    run_id: identifier(source.run_id, 'Agent Run Event Run ID 无效'),
    generation: positiveInteger(source.generation, 'Agent Run Event generation 无效'),
    sequence: positiveInteger(source.sequence, 'Agent Run Event sequence 无效'),
    created_at: timestamp(source.created_at, 'Agent Run Event 创建时间无效'),
  }
  const payload = record(source.payload, 'Agent Run Event payload 无效')
  const branch = eventPayloadBranch(kind)
  const present = ['assistant_response', 'status', 'message_delta', 'message_part', 'tool', 'approval', 'steer', 'steer_applied', 'usage', 'error', 'compaction', 'retry', 'context_usage', 'request_usage', 'progress']
    .filter((key) => payload[key] !== undefined)
  if (present.length !== 1 || present[0] !== branch) {
    throw new AgentRuntimeProtocolError('Agent Run Event 判别分支无效')
  }
  switch (kind) {
    case 'assistant_response':
      try {
        return { ...base, kind, payload: { assistant_response: decodeAssistantResponse(payload.assistant_response) } }
      } catch {
        throw new AgentRuntimeProtocolError('Agent 模型回复记录无效')
      }
    case 'request_usage':
      return { ...base, kind, payload: { request_usage: decodeRequestUsage(payload.request_usage) } }
    case 'progress':
      if (!isAgentProgressData(payload.progress)) throw new AgentRuntimeProtocolError('执行进展事件无效')
      return { ...base, kind, payload: { progress: payload.progress } }
    case 'retry':
      return { ...base, kind, payload: { retry: decodeRetryData(payload.retry) } }
    case 'compaction':
      return { ...base, kind, payload: { compaction: decodeCompactionData(payload.compaction) } }
    case 'context_usage': {
      const usage = record(payload.context_usage, 'Agent 上下文用量事件无效')
      return { ...base, kind, payload: { context_usage: decodeContextUsageFields(usage) } }
    }
    case 'status': {
      const status = record(payload.status, 'Agent status 事件无效')
      return { ...base, kind, payload: { status: { status: enumValue<AgentRunStatus>(status.status, agentRunStatuses, 'Agent status 事件状态无效') } } }
    }
    case 'message_delta': {
      const delta = record(payload.message_delta, 'Agent message delta 事件无效')
      return { ...base, kind, payload: { message_delta: {
        message_id: identifier(delta.message_id, 'Agent delta Message ID 无效'),
        part_id: identifier(delta.part_id, 'Agent delta Part ID 无效'),
        kind: enumValue(delta.kind, ['text', 'reasoning'] as const, 'Agent delta 片段类型无效'),
        delta: utf8(delta.delta, 'Agent delta 文本无效', 256 * 1024, true),
      } } }
    }
    case 'message_part':
      return { ...base, kind, payload: { message_part: decodeAgentMessagePart(payload.message_part) } }
    case 'tool_started':
    case 'tool_prepared':
    case 'tool_progress':
    case 'tool_completed':
    case 'tool_failed': {
      const tool = record(payload.tool, 'Agent Tool 事件无效')
      return { ...base, kind, payload: { tool: {
        phase: tool.phase === undefined ? undefined : enumValue(tool.phase, ['preparing', 'waiting', 'executing'] as const, 'Agent Tool 阶段无效'),
        tool_call_id: identifier(tool.tool_call_id, 'Agent Tool Call ID 无效', 256),
        tool_name: utf8(tool.tool_name, 'Agent Tool 名称无效', 256),
        arguments: tool.arguments === undefined ? undefined : jsonValue(tool.arguments),
        result: tool.result === undefined ? undefined : jsonValue(tool.result),
        duration_ms: optionalNonNegativeInteger(tool.duration_ms, 'Agent Tool 耗时无效'),
        error_code: optionalString(tool.error_code, 'Agent Tool 错误码无效', 256),
      } } }
    }
    case 'approval_waiting':
    case 'approval_resolved': {
      const approval = record(payload.approval, 'Agent 审批事件无效')
      return { ...base, kind, payload: { approval: {
        approval_id: identifier(approval.approval_id, 'Agent 审批 ID 无效'),
        decision: optionalString(approval.decision, 'Agent 审批决定无效', 64),
      } } }
    }
    case 'steer': {
      const steer = record(payload.steer, 'Agent steer 事件无效')
      return { ...base, kind, payload: { steer: {
        client_request_id: identifier(steer.client_request_id, 'Agent steer 请求 ID 无效'),
        message_id: identifier(steer.message_id, 'Agent steer Message ID 无效'),
        part_id: identifier(steer.part_id, 'Agent steer Part ID 无效'),
      } } }
    }
    case 'steer_applied': {
      const steer = record(payload.steer_applied, 'Agent steer applied 事件无效')
      return { ...base, kind, payload: { steer_applied: {
        message_id: identifier(steer.message_id, 'Agent steer applied Message ID 无效'),
        part_id: identifier(steer.part_id, 'Agent steer applied Part ID 无效'),
      } } }
    }
    case 'usage':
      return { ...base, kind, payload: { usage: decodeUsage(payload.usage) } }
    case 'error': {
      const error = record(payload.error, 'Agent error 事件无效')
      return { ...base, kind, payload: { error: {
        code: utf8(error.code, 'Agent error code 无效', 256),
        message: utf8(error.message, 'Agent error message 无效', 256 * 1024, true),
      } } }
  }
}
}

export function decodeAgentQueuedTurn(value: unknown): AgentQueuedTurn {
  const source = record(value, 'Agent 排队消息响应无效')
  const sessionId = identifier(source.session_id, 'Agent 排队消息 Session ID 无效')
  const attachments = array(source.attachments ?? [], 'Agent 排队消息附件列表无效', 8)
    .map(decodeAgentAttachment)
  if (attachments.some(({ session_id }) => session_id !== sessionId)) {
    throw new AgentRuntimeProtocolError('Agent 排队消息附件归属无效')
  }
  return {
    id: identifier(source.id, 'Agent 排队消息 ID 无效'),
    session_id: sessionId,
    client_request_id: identifier(source.client_request_id, 'Agent 排队消息请求 ID 无效'),
    queue_sequence: positiveInteger(source.queue_sequence, 'Agent 排队消息 sequence 无效'),
    prompt: utf8(source.prompt, 'Agent 排队消息内容无效', maxAgentPromptBytes),
    source_context: source.source_context === undefined
      ? undefined
      : decodeAgentSourceContext(source.source_context),
    model_id: identifier(source.model_id, 'Agent 排队消息模型 ID 无效'),
    reasoning_level: enumValue<AgentReasoningLevel>(source.reasoning_level, agentReasoningLevels, 'Agent 排队消息推理级别无效'),
    force_context_compression: bool(source.force_context_compression, 'Agent 排队消息压缩配置无效'),
    state: enumValue(source.state, agentQueuedTurnStates, 'Agent 排队消息状态无效'),
    editing: bool(source.editing, 'Agent 排队消息编辑状态无效'),
    interrupt_target_run_id: optionalString(source.interrupt_target_run_id, 'Agent 排队消息目标 Run 无效', 256),
    dispatched_run_id: optionalString(source.dispatched_run_id, 'Agent 排队消息派发 Run 无效', 256),
    error_code: optionalString(source.error_code, 'Agent 排队消息错误码无效', 256),
    error_message: optionalString(source.error_message, 'Agent 排队消息错误信息无效', 4096),
    revision: positiveInteger(source.revision, 'Agent 排队消息 revision 无效'),
    created_at: timestamp(source.created_at, 'Agent 排队消息创建时间无效'),
    updated_at: timestamp(source.updated_at, 'Agent 排队消息更新时间无效'),
    attachments,
  }
}

export function decodeAgentQueueState(value: unknown): AgentQueueState {
  const source = record(value, 'Agent 队列状态响应无效')
  return {
    session_id: identifier(source.session_id, 'Agent 队列状态 Session ID 无效'),
    state: enumValue(source.state, ['running', 'paused'] as const, 'Agent 队列运行状态无效'),
    pause_reason: optionalString(source.pause_reason, 'Agent 队列暂停原因无效', 1024),
    paused_by_run_id: optionalString(source.paused_by_run_id, 'Agent 队列暂停 Run 无效', 256),
    revision: positiveInteger(source.revision, 'Agent 队列状态 revision 无效'),
  }
}

export function decodeAgentQueuedTurnPage(value: unknown) {
  const source = record(value, 'Agent 排队消息列表响应无效')
  const items = array(source.items, 'Agent 排队消息列表无效', 200).map(decodeAgentQueuedTurn)
  unique(items.map(({ id }) => id), 'Agent 排队消息列表包含重复 ID')
  unique(items.map(({ queue_sequence }) => String(queue_sequence)), 'Agent 排队消息列表包含重复 sequence')
  ascending(items.map(({ queue_sequence }) => queue_sequence), 'Agent 排队消息 sequence 无序')
  return {
    items,
    queue_state: source.queue_state === undefined ? undefined : decodeAgentQueueState(source.queue_state),
    next_cursor: optionalString(source.next_cursor, 'Agent 排队消息 cursor 无效', 4096),
  }
}

export function decodeAgentQueuedTurnMoveResult(value: unknown): AgentQueuedTurnMoveResult {
  const source = record(value, 'Agent 排队消息移动响应无效')
  const items = array(source.items, 'Agent 排队消息移动结果无效').map((item) => {
    const change = record(item, 'Agent 排队消息顺序变更无效')
    return {
      id: identifier(change.id, 'Agent 排队消息顺序变更 ID 无效'),
      queue_sequence: positiveInteger(change.queue_sequence, 'Agent 排队消息顺序变更 sequence 无效'),
      revision: positiveInteger(change.revision, 'Agent 排队消息顺序变更 revision 无效'),
      updated_at: timestamp(change.updated_at, 'Agent 排队消息顺序变更时间无效'),
    }
  })
  unique(items.map(({ id }) => id), 'Agent 排队消息顺序变更包含重复 ID')
  unique(items.map(({ queue_sequence }) => String(queue_sequence)), 'Agent 排队消息顺序变更包含重复 sequence')
  ascending(items.map(({ queue_sequence }) => queue_sequence), 'Agent 排队消息顺序变更 sequence 无序')
  return { items }
}
export function decodeAgentRunEventPage(value: unknown): AgentRunEventPage {
  const source = record(value, 'Agent Run Event 列表响应无效')
  const items = array(source.items, 'Agent Run Event 列表无效', 200).map(decodeAgentRunEvent)
  unique(items.map(({ id }) => id), 'Agent Run Event 列表包含重复 ID')
  ascending(items.map(({ sequence }) => sequence), 'Agent Run Event sequence 无序')
  contiguous(items.map(({ sequence }) => sequence), 'Agent Run Event sequence 不连续')
  if (items.some((item) => item.run_id !== items[0]?.run_id || item.generation !== items[0]?.generation)) {
    throw new AgentRuntimeProtocolError('Agent Run Event 列表归属无效')
  }
  return {
    items,
    next_after_sequence: optionalPositiveInteger(source.next_after_sequence, 'Agent Run Event 增量游标无效'),
  }
}

export function decodeAgentWorkspaceEvent(value: unknown): AgentWorkspaceEvent {
  const source = record(value, 'Agent Workspace 事件无效')
  const revision = nonNegativeInteger(source.revision, 'Agent Workspace revision 无效')
  if (source.type === 'snapshot') {
    const sessions = array(source.sessions, 'Agent Workspace Session 快照无效').map(decodeAgentSession)
    const groups = decodeAgentSessionGroups({ items: source.session_groups ?? [] }).items
    const activeRuns = array(source.active_runs, 'Agent Workspace Run 快照无效').map(decodeAgentRun)
    const queuedTurns = array(source.queued_turns ?? [], 'Agent Workspace 排队消息快照无效').map(decodeAgentQueuedTurn)
    const queueStates = array(source.queue_states ?? (source.queue_state === undefined ? [] : [source.queue_state]), 'Agent 会话队列快照无效').map(decodeAgentQueueState)
    unique(sessions.map(({ id }) => id), 'Agent Workspace Session 快照包含重复 ID')
    unique(activeRuns.map(({ id }) => id), 'Agent Workspace Run 快照包含重复 ID')
    unique(activeRuns.map(({ session_id }) => session_id), '同一会话存在多个活动 Run')
    unique(queueStates.map(({ session_id }) => session_id), 'Agent 队列快照包含重复会话')
    unique(queuedTurns.map(({ id }) => id), 'Agent Workspace 排队消息快照包含重复 ID')
    unique(
      queuedTurns.map(({ session_id, queue_sequence }) => `${session_id}\u0000${queue_sequence}`),
      'Agent Workspace 排队消息快照包含重复 sequence',
    )
    const sessionIDs = new Set(sessions.map(({ id }) => id))
    if (
      queuedTurns.some(({ session_id }) => !sessionIDs.has(session_id))
      || queueStates.some(({ session_id }) => !sessionIDs.has(session_id))
    ) {
      throw new AgentRuntimeProtocolError('Agent Workspace 排队消息快照归属无效')
    }
    if (activeRuns.some(({ status, session_id }) => !isAgentRunActive(status) || !sessionIDs.has(session_id))) {
      throw new AgentRuntimeProtocolError('Agent Workspace 活动 Run 快照无效')
    }
    return { type: source.type, revision, sessions, session_groups: groups, active_runs: activeRuns, queued_turns: queuedTurns, queue_states: queueStates }
  }
  if (revision === 0) {
    throw new AgentRuntimeProtocolError('Agent Workspace 增量 revision 无效')
  }
  if (source.type === 'upsert') {
    const keys = ['session', 'session_group', 'run', 'message', 'run_event', 'queued_turn', 'queue_state'].filter((key) => source[key] !== undefined)
    if (keys.length !== 1) throw new AgentRuntimeProtocolError('Agent Workspace upsert 必须只包含一个实体')
    if (keys[0] === 'session') return { type: source.type, revision, session: decodeAgentSession(source.session) }
    if (keys[0] === 'session_group') return { type: source.type, revision, session_group: decodeAgentSessionGroup(source.session_group) }
    if (keys[0] === 'run') return { type: source.type, revision, run: decodeAgentRun(source.run) }
    if (keys[0] === 'message') return { type: source.type, revision, message: decodeAgentMessage(source.message) }
    if (keys[0] === 'run_event') return { type: source.type, revision, run_event: decodeAgentRunEvent(source.run_event) }
    if (keys[0] === 'queued_turn') return { type: source.type, revision, queued_turn: decodeAgentQueuedTurn(source.queued_turn) }
    return { type: source.type, revision, queue_state: decodeAgentQueueState(source.queue_state) }
  }
  if (source.type === 'removed') {
    const entity = enumValue(source.entity, ['session', 'session_group', 'run', 'message', 'queued_turn'] as const, 'Agent Workspace removed 实体无效')
    const sessionId = source.session_id === undefined
      ? undefined
      : identifier(source.session_id, 'Agent Workspace removed Session ID 无效')
    if (entity === 'queued_turn' && !sessionId) {
      throw new AgentRuntimeProtocolError('Agent Workspace 排队消息删除事件缺少 Session ID')
    }
    return {
      type: source.type,
      revision,
      entity,
      id: identifier(source.id, 'Agent Workspace removed ID 无效'),
      session_id: sessionId,
    }
  }
  throw new AgentRuntimeProtocolError('Agent Workspace 事件类型无效')
}

function decodeModelSnapshot(value: unknown): AgentRunModelSnapshot {
  const source = record(value, 'Agent Run 模型快照无效')
  const reasoningControl = enumValue<AgentModelReasoningControl>(
    source.reasoning_control,
    agentModelReasoningControls,
    'Agent Run 推理控制无效',
  )
  const supportedReasoningLevels = decodeSnapshotReasoningLevels(source.supported_reasoning_levels)
  const supportsReasoning = bool(source.supports_reasoning, 'Agent Run reasoning 能力无效')
  if (supportsReasoning !== (reasoningControl !== 'none')) {
    throw new AgentRuntimeProtocolError('Agent Run 推理能力与控制方式不一致')
  }
  if (reasoningControl === 'none'
    && (supportedReasoningLevels.length !== 1 || supportedReasoningLevels[0] !== 'off')) {
    throw new AgentRuntimeProtocolError('Agent Run 推理控制与支持级别不一致')
  }
  if (reasoningControl === 'openai_effort'
    && !supportedReasoningLevels.some((level) => level !== 'off')) {
    throw new AgentRuntimeProtocolError('Agent Run 推理控制必须声明至少一个推理档位')
  }
  return {
    api_mode: enumValue<AgentApiMode>(source.api_mode, agentApiModes, 'Agent Run API 模式无效'),
    base_url: utf8(source.base_url, 'Agent Run 模型地址无效', 2048),
    model_id: utf8(source.model_id, 'Agent Run 模型 ID 无效', 200),
    provider_id: identifier(source.provider_id, 'Agent Run 快照 Provider ID 无效'),
    provider_name: utf8(source.provider_name, 'Agent Run 快照 Provider 名称无效', 80),
    model_display_name: utf8(source.model_display_name, 'Agent Run 快照模型名称无效', 200),
    provider_revision: positiveInteger(source.provider_revision, 'Agent Run 快照 Provider revision 无效'),
    model_revision: positiveInteger(source.model_revision, 'Agent Run 快照模型 revision 无效'),
    context_window_tokens: positiveInteger(source.context_window_tokens, 'Agent Run 上下文窗口无效'),
    max_output_tokens: positiveInteger(source.max_output_tokens, 'Agent Run 输出上限无效'),
    context_compaction_threshold_percent: decodeCompactionThreshold(source.context_compaction_threshold_percent),
    supports_images: bool(source.supports_images, 'Agent Run 图片能力无效'),
    reasoning_control: reasoningControl,
    supported_reasoning_levels: supportedReasoningLevels,
    supports_reasoning: supportsReasoning,
  }
}

function decodeSnapshotReasoningLevels(value: unknown): AgentReasoningLevel[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > agentReasoningLevels.length) {
    throw new AgentRuntimeProtocolError('Agent Run 推理级别集合无效')
  }
  const levels = value.map((item) => enumValue<AgentReasoningLevel>(
    item,
    agentReasoningLevels,
    'Agent Run 推理级别集合无效',
  ))
  unique(levels, 'Agent Run 推理级别集合包含重复值')
  return levels
}

function decodeContextUsageBasis(value: unknown) {
  return enumValue(value, ['pi_estimate', 'provider_usage'] as const, 'Agent 上下文占用来源无效')
}

function decodeContextUsageFields(source: Record<string, unknown>): AgentContextUsageData {
  const available = bool(source.compression_available, 'Agent 上下文压缩能力无效')
  const status = source.compression_status === undefined ? undefined
    : enumValue(source.compression_status, ['unknown', 'available', 'unavailable'] as const, 'Agent 上下文压缩评估无效')
  if (status !== undefined && available !== (status === 'available')) {
    throw new AgentRuntimeProtocolError('Agent 上下文压缩能力与评估状态不一致')
  }
  return {
    estimated_tokens: nonNegativeInteger(source.estimated_tokens, 'Agent 上下文 Token 估算无效'),
    context_window_tokens: positiveInteger(source.context_window_tokens, 'Agent 上下文窗口无效'),
    estimated: bool(source.estimated, 'Agent 上下文估算状态无效'),
    warning: bool(source.warning, 'Agent 上下文预警状态无效'),
    compression_available: available,
    ...(source.compression_trigger_tokens === undefined ? {} : { compression_trigger_tokens: positiveInteger(source.compression_trigger_tokens, '压缩阈值无效') }),
    ...(source.basis === undefined ? {} : { basis: decodeContextUsageBasis(source.basis) }),
    ...(status === undefined ? {} : { compression_status: status }),
  }
}

function decodeCompactionThreshold(value: unknown) {
  const threshold = value === undefined ? 80 : positiveInteger(value, 'Agent 自动压缩阈值无效')
  if (threshold < 50 || threshold > 95) throw new AgentRuntimeProtocolError('Agent 自动压缩阈值超出范围')
  return threshold
}

function decodeRetryData(value: unknown): AgentRetryData {
  const source = record(value, 'Agent 重试事件无效')
  const status = enumValue(source.status, ['waiting', 'requesting', 'completed', 'failed', 'cancelled'] as const, 'Agent 重试状态无效')
  const attempt = nonNegativeInteger(source.attempt, 'Agent 重试次数无效')
  const duration = optionalNonNegativeInteger(source.duration_ms, 'Agent 重试耗时无效')
  if (source.max_retries !== 3 || attempt > 3 || (status === 'waiting' && attempt >= 3)
    || ((status === 'requesting' || status === 'completed') && attempt === 0)
    || (duration !== undefined && (status === 'waiting' || status === 'requesting'))) {
    throw new AgentRuntimeProtocolError('Agent 重试次数与阶段不匹配')
  }
  return {
    retry_id: identifier(source.retry_id, 'Agent 重试 ID 无效'),
    assistant_message_id: identifier(source.assistant_message_id, 'Agent 重试消息 ID 无效'),
    purpose: enumValue(source.purpose, ['response', 'compaction'] as const, 'Agent 重试用途无效'),
    after_part_sequence: nonNegativeInteger(source.after_part_sequence, 'Agent 重试位置无效'),
    status,
    attempt,
    max_retries: 3,
    delay_ms: nonNegativeInteger(source.delay_ms, 'Agent 重试等待时间无效'),
    error_message: utf8(source.error_message, 'Agent 重试错误详情无效', 4096, true),
    duration_ms: duration,
  }
}

function decodeRetryActivity(value: unknown): AgentRetryActivity {
  const source = record(value, 'Agent 重试活动无效')
  return { ...decodeRetryData(source), created_at: timestamp(source.created_at, 'Agent 重试活动时间无效') }
}

function decodeCompactionData(value: unknown): AgentCompactionData {
  const source = record(value, 'Agent 上下文压缩事件无效')
  return {
    compaction_id: identifier(source.compaction_id, 'Agent 压缩 ID 无效'),
    status: enumValue(source.status, ['started', 'completed', 'failed', 'cancelled'] as const, 'Agent 压缩状态无效'),
    reason: enumValue(source.reason, ['threshold', 'manual'] as const, 'Agent 压缩原因无效'),
    assistant_message_id: identifier(source.assistant_message_id, 'Agent 压缩消息 ID 无效'),
    after_part_sequence: nonNegativeInteger(source.after_part_sequence, 'Agent 压缩位置无效'),
    tokens_before: nonNegativeInteger(source.tokens_before, 'Agent 压缩前 Token 无效'),
    tokens_after: optionalNonNegativeInteger(source.tokens_after, 'Agent 压缩后 Token 无效'),
    context_window_tokens: optionalPositiveInteger(source.context_window_tokens, 'Agent 压缩窗口容量无效'),
    duration_ms: optionalNonNegativeInteger(source.duration_ms, 'Agent 压缩耗时无效'),
    error_code: optionalString(source.error_code, 'Agent 压缩错误码无效', 256),
  }
}

function decodeCompactionActivity(value: unknown): AgentCompactionActivity {
  const source = record(value, 'Agent 压缩活动无效')
  return { ...decodeCompactionData(source), created_at: timestamp(source.created_at, 'Agent 压缩活动时间无效') }
}

function decodeAgentContextCheckpoint(value: unknown) {
  const source = record(value, 'Agent 上下文 Checkpoint 无效')
  return {
    boundary_message_sequence: positiveInteger(
      source.boundary_message_sequence,
      'Agent 上下文 Checkpoint 消息边界无效',
    ),
    estimated_tokens: nonNegativeInteger(
      source.estimated_tokens,
      'Agent 上下文 Checkpoint Token 估算无效',
    ),
    created_at: timestamp(source.created_at, 'Agent 上下文 Checkpoint 创建时间无效'),
  }
}

function decodeUsage(value: unknown): AgentUsage {
  const source = record(value, 'Agent usage 无效')
  const inputTokens = nonNegativeInteger(source.input_tokens, 'Agent input token 无效')
  const cacheReadTokens = nonNegativeInteger(source.cache_read_tokens, 'Agent cache read token 无效')
  const cacheWriteTokens = nonNegativeInteger(source.cache_write_tokens, 'Agent cache write token 无效')
  const outputTokens = nonNegativeInteger(source.output_tokens, 'Agent output token 无效')
  const reasoningTokens = nonNegativeInteger(source.reasoning_tokens, 'Agent reasoning token 无效')
  const totalTokens = nonNegativeInteger(source.total_tokens, 'Agent total token 无效')
  if (reasoningTokens > outputTokens) {
    throw new AgentRuntimeProtocolError('Agent reasoning token 不得超过 output token')
  }
  const minimumTotal = inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens
  if (!Number.isSafeInteger(minimumTotal) || totalTokens < minimumTotal) {
    throw new AgentRuntimeProtocolError('Agent total token 小于 input、缓存与 output token 之和')
  }
  return {
    input_tokens: inputTokens,
    cache_read_tokens: cacheReadTokens,
    cache_write_tokens: cacheWriteTokens,
    output_tokens: outputTokens,
    reasoning_tokens: reasoningTokens,
    total_tokens: totalTokens,
    estimated: bool(source.estimated, 'Agent usage 估算状态无效'),
  }
}

function decodeAgentMessageTurnUsage(value: unknown) {
  const source = record(value, 'Agent 消息本轮 Token 用量无效')
  const errorCode = source.error_code === undefined
    ? undefined
    : utf8(source.error_code, 'Agent 消息本轮错误码无效', 80)
  const startedAt = optionalTimestamp(source.started_at, 'Agent 消息本轮开始时间无效')
  const completedAt = optionalTimestamp(source.completed_at, 'Agent 消息本轮完成时间无效')
  const errorMessage = optionalString(source.error_message, 'Agent 消息本轮错误说明无效', 4096)
  return {
    run_id: identifier(source.run_id, 'Agent 消息本轮 Run ID 无效'),
    usage: decodeUsage(source.usage),
    ...(errorCode ? { error_code: errorCode } : {}),
    ...(errorMessage !== undefined ? { error_message: errorMessage } : {}),
    ...(startedAt ? { started_at: startedAt } : {}),
    ...(completedAt ? { completed_at: completedAt } : {}),
  }
}

export function decodeAgentSessionUsage(
  value: unknown,
  expectedSessionId?: string,
): AgentSessionUsage {
  const source = record(value, 'Agent 会话 Token 统计响应无效')
  const sessionId = identifier(source.session_id, 'Agent 会话 Token 统计 Session ID 无效')
  if (expectedSessionId !== undefined && sessionId !== expectedSessionId) {
    throw new AgentRuntimeProtocolError('Agent 会话 Token 统计归属无效')
  }
  return {
    session_id: sessionId,
    run_count: nonNegativeInteger(source.run_count, 'Agent 会话 Run 数量无效'),
    ...decodeUsage(source),
    updated_at: optionalTimestamp(source.updated_at, 'Agent 会话 Token 统计更新时间无效'),
  }
}

function eventPayloadBranch(kind: AgentRunEventKind) {
  if (kind.startsWith('tool_')) return 'tool'
  if (kind.startsWith('approval_')) return 'approval'
  return kind
}

function jsonValue(value: unknown, depth = 0): AgentJsonValue {
  if (depth > 32) throw new AgentRuntimeProtocolError('Agent JSON 投影嵌套过深')
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (Array.isArray(value)) return value.map((item) => jsonValue(item, depth + 1))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonValue(item, depth + 1)]))
  }
  throw new AgentRuntimeProtocolError('Agent JSON 投影无效')
}

function record(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AgentRuntimeProtocolError(message)
  return value as Record<string, unknown>
}

function array(value: unknown, message: string, maximumItems?: number) {
  if (!Array.isArray(value) || (maximumItems !== undefined && value.length > maximumItems)) {
    throw new AgentRuntimeProtocolError(message)
  }
  return value
}

function identifier(value: unknown, message: string, maxBytes = 128) {
  return utf8(value, message, maxBytes)
}

function optionalIdentifier(value: unknown, message: string, maxBytes = 128) {
  // v1 旧投影用空字符串表达文件资源没有主机或 SSH 依赖，统一归一为未设置。
  return value === undefined || value === '' ? undefined : identifier(value, message, maxBytes)
}

function utf8(value: unknown, message: string, maxBytes: number, allowEmpty = false) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim()) || new TextEncoder().encode(value).byteLength > maxBytes) {
    throw new AgentRuntimeProtocolError(message)
  }
  return value
}

function optionalString(value: unknown, message: string, maxBytes: number) {
  return value === undefined ? undefined : utf8(value, message, maxBytes, true)
}

function bool(value: unknown, message: string) {
  if (typeof value !== 'boolean') throw new AgentRuntimeProtocolError(message)
  return value
}

function nonNegativeInteger(value: unknown, message: string) {
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new AgentRuntimeProtocolError(message)
  return Number(value)
}

function positiveInteger(value: unknown, message: string) {
  const result = nonNegativeInteger(value, message)
  if (result === 0) throw new AgentRuntimeProtocolError(message)
  return result
}

function optionalPositiveInteger(value: unknown, message: string) {
  return value === undefined ? undefined : positiveInteger(value, message)
}

function optionalNonNegativeInteger(value: unknown, message: string) {
  return value === undefined ? undefined : nonNegativeInteger(value, message)
}

function timestamp(value: unknown, message: string) {
  const result = utf8(value, message, 64)
  if (!Number.isFinite(Date.parse(result))) throw new AgentRuntimeProtocolError(message)
  return result
}

function optionalTimestamp(value: unknown, message: string) {
  return value === undefined ? undefined : timestamp(value, message)
}

function enumValue<T extends string>(value: unknown, values: readonly T[], message: string): T {
  if (typeof value !== 'string' || !values.includes(value as T)) throw new AgentRuntimeProtocolError(message)
  return value as T
}

function unique(values: string[], message: string) {
  if (new Set(values).size !== values.length) throw new AgentRuntimeProtocolError(message)
}

function ascending(values: number[], message: string) {
  if (values.some((value, index) => index > 0 && value <= values[index - 1]!)) {
    throw new AgentRuntimeProtocolError(message)
  }
}

function contiguous(values: number[], message: string) {
  if (values.some((value, index) => index > 0 && value !== values[index - 1]! + 1)) {
    throw new AgentRuntimeProtocolError(message)
  }
}
