import type {
  McpApproval,
  McpApprovalDecisionResult,
  McpApprovalEvent,
  McpApprovalKind,
  McpApprovalOperation,
  McpApprovalSnapshot,
  McpApprovalState,
} from '#entities/mcp-access'
import { decodeCommandEnvironment, decodeCommandExecutionMode, elementActionKinds } from '#common/contracts'
import { decodeWorkflowExchangeApproval } from './workflowExchangeApproval.ts'
import { decodeLocalApproval } from './localApproval.ts'
import { environmentApprovalOperation } from './environmentApproval.ts'
import {
  McpAccessProtocolError,
  optionalArray,
  optionalBoolean,
  optionalNonNegativeInteger,
  optionalRecord,
  optionalString,
  optionalStringArray,
  requireArray,
  requireBoolean,
  requireNonNegativeInteger,
  requireRecord,
  requireString,
} from './base.ts'

const approvalStates = new Set<McpApprovalState>([
  'pending',
  'dispatching',
  'approved',
  'rejected',
  'expired',
  'cancelled',
  'dispatch_conflict',
])
const approvalEventTypes = new Set<McpApprovalEvent['type']>([
  'mcp_approval_snapshot',
  'mcp_approval_update',
])
const approvalKinds = new Set<McpApprovalKind>([
  'local_tool',
  'external_tool',
  'desktop_workflow',
  'screen_analysis',
  'desktop',
  'command',
  'environment',
  'files',
  'remoteops',
  'forwarding',
  'mount',
  'snippet',
])
const overwritePolicies = new Set<McpApprovalOperation['overwrite_policy']>([
  'rename',
  'skip',
  'overwrite',
])
const maxBatchRenameMappings = 500
const maxBatchRenameRules = 32

export function decodeMcpApprovalSnapshot(value: unknown): McpApprovalSnapshot {
  const snapshot = requireRecord(value, 'MCP 审批快照缺失')
  return {
    instance_id: requireString(snapshot.instance_id, 'MCP 审批实例 ID 缺失'),
    revision: requireNonNegativeInteger(snapshot.revision, 'MCP 审批快照修订号无效'),
    items: requireArray(snapshot.items, 'MCP 审批列表无效').map(decodeMcpApproval),
  }
}

export function decodeMcpApprovalEvent(value: unknown): McpApprovalEvent {
  const event = requireRecord(value, 'MCP 审批事件缺失')
  const type = requireString(event.type, 'MCP 审批事件类型缺失')
  if (!approvalEventTypes.has(type as McpApprovalEvent['type'])) {
    throw new McpAccessProtocolError('MCP 审批事件类型无效')
  }
  return {
    type: type as McpApprovalEvent['type'],
    snapshot: decodeMcpApprovalSnapshot(event.snapshot),
  }
}

export function decodeMcpApprovalDecisionResult(value: unknown): McpApprovalDecisionResult {
  const result = requireRecord(value, 'MCP 审批结果缺失')
  return { approval: decodeMcpApproval(result.approval) }
}

export function decodeMcpApproval(value: unknown): McpApproval {
  const approval = requireRecord(value, 'MCP 审批请求缺失')
  const state = requireString(approval.state, 'MCP 审批请求状态缺失')
  if (!approvalStates.has(state as McpApprovalState)) {
    throw new McpAccessProtocolError('MCP 审批请求状态无效')
  }
  const kind = optionalString(approval.kind) ?? 'command'
  if (!approvalKinds.has(kind as McpApprovalKind)) {
    throw new McpAccessProtocolError('MCP 审批请求类型无效')
  }
  const normalizedKind = kind as McpApprovalKind
  const operation = normalizedKind === 'environment'
    ? environmentApprovalOperation(approval.operation)
    : approval.operation === undefined ? undefined : decodeMcpApprovalOperation(approval.operation, normalizedKind, state as McpApprovalState)
  if (normalizedKind !== 'command' && !operation) {
    throw new McpAccessProtocolError(approvalOperationMissingMessage[normalizedKind])
  }
  const sessionBound = normalizedKind === 'command' || normalizedKind === 'remoteops'
  const common = {
    id: requireString(approval.id, 'MCP 审批请求 ID 缺失'),
    revision: requireNonNegativeInteger(approval.revision, 'MCP 审批请求修订号无效'),
    client_id: requireString(approval.client_id, 'MCP 审批客户端 ID 缺失'),
    client_name: requireString(approval.client_name, 'MCP 审批客户端名称缺失'),
    client_request_id: requireString(approval.client_request_id, 'MCP 审批请求标识缺失'),
    session_ids: (sessionBound
      ? requireArray(approval.session_ids, 'MCP 审批会话列表无效')
      : optionalArray(approval.session_ids, 'MCP 审批会话列表无效'))
      .map((sessionId) => requireString(sessionId, 'MCP 审批会话 ID 无效')),
    targets: (sessionBound
      ? requireArray(approval.targets, 'MCP 审批目标列表无效')
      : optionalArray(approval.targets, 'MCP 审批目标列表无效')).map((targetValue) => {
      const target = requireRecord(targetValue, 'MCP 审批目标无效')
      const execution_mode = decodeCommandExecutionMode(target.execution_mode)
      const environment = decodeCommandEnvironment(target.environment)
      if (environment && execution_mode !== 'isolated') throw new McpAccessProtocolError('命令环境与审批执行方式不匹配')
      return {
        execution_mode, environment,
        id: requireString(target.id, 'MCP 审批目标 ID 缺失'),
        host_id: requireString(target.host_id, 'MCP 审批目标主机 ID 缺失'),
        host_name: optionalString(target.host_name),
        endpoint: optionalString(target.endpoint),
        status: requireString(target.status, 'MCP 审批目标状态缺失'),
        phase: optionalString(target.phase),
        started_at: requireString(target.started_at, 'MCP 审批目标开始时间缺失'),
        connected_at: optionalString(target.connected_at),
        ended_at: optionalString(target.ended_at),
        host_key_confirmation_required: requireBoolean(
          target.host_key_confirmation_required,
          'MCP 审批目标主机密钥状态无效',
        ),
        owned_by_client: requireBoolean(target.owned_by_client, 'MCP 审批目标归属状态无效'),
      }
    }),
    state: state as McpApprovalState,
    task_id: optionalString(approval.task_id),
    error_code: optionalString(approval.error_code),
    error_message: optionalString(approval.error_message),
    created_at: requireString(approval.created_at, 'MCP 审批请求创建时间缺失'),
    updated_at: requireString(approval.updated_at, 'MCP 审批请求更新时间缺失'),
    expires_at: requireString(approval.expires_at, 'MCP 审批请求过期时间缺失'),
  }
  if (normalizedKind === 'files') {
    return {
      ...common,
      kind: 'files',
      command: optionalString(approval.command) ?? '',
      operation: operation!,
    }
  }
  if (normalizedKind === 'remoteops') {
    return {
      ...common,
      kind: 'remoteops',
      command: optionalString(approval.command) ?? '',
      operation: operation!,
    }
  }
  if (normalizedKind === 'forwarding') {
    return {
      ...common,
      kind: 'forwarding',
      command: optionalString(approval.command) ?? '',
      operation: operation!,
    }
  }
  if (normalizedKind === 'desktop') return { ...common, kind: 'desktop', command: '', operation: operation! }
  if (normalizedKind === 'mount') return { ...common, kind: 'mount', command: '', operation: operation! }
  if (normalizedKind === 'environment') {
    return { ...common, kind: 'environment', agent_session_id: optionalString(approval.agent_session_id),
      command: '', operation: operation!, error_message: undefined, targets: [], session_ids: [] }
  }
  if (normalizedKind === 'external_tool') return { ...common, kind: 'external_tool', command: '', operation: operation! }
  if (normalizedKind === 'local_tool') return { ...common, kind: 'local_tool', command: '', operation: operation! }
  if (normalizedKind === 'desktop_workflow') return { ...common, kind: 'desktop_workflow', command: '', operation: operation! }
  if (normalizedKind === 'screen_analysis') return { ...common, kind: 'screen_analysis', command: '', operation: operation! }
  if (normalizedKind === 'snippet') {
    return {
      ...common,
      kind: 'snippet',
      command: optionalString(approval.command) ?? '',
      operation: operation!,
    }
  }
  if (common.targets.some(target => target.environment)) {
    const ids = new Set(common.session_ids)
    if (ids.size !== common.session_ids.length || common.targets.length !== ids.size
      || common.targets.some(target => !target.environment || !ids.delete(target.id))) {
      throw new McpAccessProtocolError('命令环境摘要未完整对应审批目标')
    }
  }
  return {
    ...common,
    kind: 'command',
    command: requireString(approval.command, 'MCP 审批命令缺失'),
  }
}

function decodeMcpApprovalOperation(
  value: unknown,
  kind: McpApprovalKind,
  state: McpApprovalState,
): McpApprovalOperation {
  const operation = requireRecord(value, 'MCP 审批操作无效')
  const action = requireString(operation.action, 'MCP 审批操作类型缺失')
  const windows = decodeWorkflowWindows(operation.workflow_windows, kind, action)
  if (kind === 'local_tool') {
    if (action !== 'local_tool') throw new McpAccessProtocolError('本地操作审批动作无效')
    return { action, local: decodeLocalApproval(operation.local), remote_paths: [], local_paths: [], rename_mappings: [] }
  }
  if (kind === 'external_tool') {
    const external = requireRecord(operation.external, '外部工具审批来源缺失')
    if (action !== 'external_tool') throw new McpAccessProtocolError('外部工具审批动作无效')
    return { action, external: {source_id:requireString(external.source_id,'外部来源 ID 缺失'),source_name:requireString(external.source_name,'外部来源名称缺失'),
      tool:requireString(external.tool,'外部工具名称缺失'),arguments:requireString(external.arguments,'外部工具参数缺失')},remote_paths:[],local_paths:[],rename_mappings:[] }
  }
  const resourceKind = operation.resource_kind === undefined
    ? undefined
    : requireString(operation.resource_kind, 'MCP 审批资源类型无效')
  if (resourceKind && !(['desktop', 'desktop_workflow'].includes(kind) ? ['rdp', 'vnc', 'host_desktop'] : ['images', 'volumes', 'networks']).includes(resourceKind)) {
    throw new McpAccessProtocolError('MCP 审批资源类型无效')
  }
  const hostKind = resourceKind === 'host_desktop' ? optionalRecord(operation.host_source)?.kind : undefined
  if (kind === 'desktop') {
    requireString(operation.resource_id, 'MCP 桌面审批目标缺失')
    const elementWrite = elementActionKinds.some(kind => action === `elements.${kind}`) && resourceKind === 'host_desktop' &&
      operation.mode === 'window_write' && operation.timeout_seconds === undefined
    const inputControl = action === 'control.acquire' && !!resourceKind &&
      ['observe_to_control', 'takeover'].includes(String(operation.mode)) && operation.timeout_seconds === 1800
    if (!elementWrite && !inputControl) {
      throw new McpAccessProtocolError('MCP 桌面审批范围无效')
    }
    if (elementWrite) requireString(operation.target_resource_name, 'MCP 控件审批目标缺失')
  }
  const internal = optionalBoolean(operation.internal, 'MCP Docker 内部网络标识无效')
  if (kind === 'screen_analysis') {
    requireString(operation.resource_id, 'MCP 分析记录审批目标缺失')
    if (action !== 'delete' || operation.domain !== 'screen_analysis' || resourceKind) throw new McpAccessProtocolError('MCP 分析记录审批范围无效')
  }
  if (kind === 'desktop_workflow' && ['import', 'export', 'export_template'].includes(action)) {
    return decodeWorkflowExchangeApproval(operation, action, state)
  }
  if (kind === 'desktop_workflow') {
    requireString(operation.script_id, 'MCP 脚本审批目标缺失')
    if (requireNonNegativeInteger(operation.script_version, 'MCP 脚本审批版本无效') < 1 || !['run', 'delete'].includes(action)) {
      throw new McpAccessProtocolError('MCP 脚本审批范围无效')
    }
    if (action === 'run') {
      requireString(operation.run_id, 'MCP 脚本审批运行缺失')
      if (!windows) requireString(operation.resource_id, 'MCP 脚本审批连接缺失')
      // 本机只管理观察绑定，不借用 RDP/VNC 的连接关闭策略。
      const lifecycles = resourceKind === 'host_desktop' ? ['binding_only'] : ['keep_connection', 'close_owned', 'existing_connection']
      const windowRun = resourceKind === 'host_desktop' && operation.timeout_seconds === undefined &&
        ['window_read', 'window_write'].includes(String(operation.mode))
      const mixedRun = resourceKind === 'host_desktop' && operation.mode === 'mixed_desktop' && operation.timeout_seconds === undefined &&
        typeof operation.resource_id === 'string' && !!operation.resource_id && (!windows || windows.every(window => !!window.application_id && !!window.title_match))
      const inputControl = !!resourceKind && operation.timeout_seconds === 1800 &&
        ['observe_to_control', 'takeover'].includes(String(operation.mode))
      if ((!windowRun && !mixedRun && !inputControl) || !lifecycles.includes(String(operation.lifecycle)) ||
        windows && !mixedRun && (!windowRun || (operation.mode === 'window_write') !== windows.some(window => window.mode === 'window_write'))) {
        throw new McpAccessProtocolError('MCP 脚本运行授权范围无效')
      }
    }
  }
  if (kind === 'remoteops' && operation.domain === 'docker' && resourceKind
    && (state === 'pending' || state === 'dispatching')) {
    const actions = resourceKind === 'images'
      ? ['tag', 'remove']
      : resourceKind === 'volumes' ? ['create', 'remove'] : ['create', 'connect', 'disconnect', 'remove']
    if (!actions.includes(action)) throw new McpAccessProtocolError('MCP Docker 资源操作无效')
    requireString(action === 'create' ? operation.resource_name : operation.resource_id, 'MCP Docker 审批目标缺失')
    if (action === 'tag') requireString(operation.image_tag, 'MCP Docker 目标标签缺失')
    if (action === 'connect' || action === 'disconnect') {
      requireString(operation.target_resource_id, 'MCP Docker 目标容器缺失')
    }
    if (action === 'create' && resourceKind === 'networks' && internal === undefined) {
      throw new McpAccessProtocolError('MCP Docker 网络隔离选项缺失')
    }
  }
  const overwritePolicy = optionalString(operation.overwrite_policy)
  if (kind === 'mount') {
    if (operation.domain !== 'mounts' || !['profile_create', 'profile_update', 'start', 'stop', 'sync', 'reconnect'].includes(action)
      || !['read_only', 'read_write'].includes(String(operation.mode))) {
      throw new McpAccessProtocolError('MCP 挂载审批范围无效')
    }
    requireString(operation.local_target, 'MCP 挂载位置缺失')
    requireString(operation.target_resource_id, 'MCP 挂载文件来源缺失')
    requireString(operation.resource_name, 'MCP 挂载名称缺失')
  }
  if (overwritePolicy && !overwritePolicies.has(overwritePolicy as McpApprovalOperation['overwrite_policy'])) {
    throw new McpAccessProtocolError('MCP 文件管理审批冲突策略无效')
  }
  const ruleCount = optionalNonNegativeInteger(operation.rule_count, 'MCP 文件管理批量重命名规则数无效')
  if (ruleCount !== undefined && ruleCount > maxBatchRenameRules) {
    throw new McpAccessProtocolError('MCP 文件管理批量重命名规则数超出限制')
  }
  const renameMappings = optionalArray(operation.rename_mappings, 'MCP 文件管理批量重命名映射无效')
  if (renameMappings.length > maxBatchRenameMappings) {
    throw new McpAccessProtocolError('MCP 文件管理批量重命名映射数量超出限制')
  }
  const nonAtomic = optionalBoolean(operation.non_atomic, 'MCP 移动非原子标识无效')
  const itemCount = optionalNonNegativeInteger(operation.item_count, 'MCP 文件管理审批项目数无效')
  const totalBytes = optionalNonNegativeInteger(operation.total_bytes, 'MCP 文件管理审批字节数无效')
  const remotePaths = optionalStringArray(operation.remote_paths, 'MCP 文件管理审批远程路径无效')
  const deleteDetails = {
    recursive: optionalBoolean(operation.recursive, 'MCP 文件管理删除递归标识无效'),
    top_level_count: optionalNonNegativeInteger(operation.top_level_count, 'MCP 文件管理删除顶层项目数无效'),
    file_count: optionalNonNegativeInteger(operation.file_count, 'MCP 文件管理删除文件数无效'),
    directory_count: optionalNonNegativeInteger(operation.directory_count, 'MCP 文件管理删除目录数无效'),
    symlink_count: optionalNonNegativeInteger(operation.symlink_count, 'MCP 文件管理删除符号链接数无效'),
  }
  if (kind === 'files' && action === 'delete' && (state === 'pending' || state === 'dispatching')) {
    requireString(operation.file_session_id, 'MCP 文件管理删除文件会话缺失')
    validateDeleteApproval({ ...deleteDetails, item_count: itemCount, total_bytes: totalBytes, remote_paths: remotePaths })
  }
  const awaitingBatchRenameDecision = kind === 'files'
    && action === 'batch_rename'
    && (state === 'pending' || state === 'dispatching')
  if (awaitingBatchRenameDecision && (itemCount === undefined || itemCount === 0)) {
    throw new McpAccessProtocolError('MCP 文件管理批量重命名项目数缺失')
  }
  if (awaitingBatchRenameDecision && renameMappings.length === 0) {
    throw new McpAccessProtocolError('MCP 文件管理批量重命名映射缺失')
  }
  if (awaitingBatchRenameDecision && renameMappings.length !== itemCount) {
    throw new McpAccessProtocolError('MCP 文件管理批量重命名映射数量与项目数不一致')
  }
  return {
    action,
    workflow_windows: windows,
    script_id: optionalString(operation.script_id),
    script_version: optionalNonNegativeInteger(operation.script_version, 'MCP 脚本审批版本无效'),
    run_id: optionalString(operation.run_id),
    domain: kind === 'remoteops'
      ? requireString(operation.domain, 'MCP 远程运维审批领域缺失')
      : optionalString(operation.domain),
    resource_id: optionalString(operation.resource_id),
    resource_name: optionalString(operation.resource_name),
    resource_kind: resourceKind as McpApprovalOperation['resource_kind'],
    ...(hostKind === 'screen' || hostKind === 'window' ? { host_source: { kind: hostKind } } : {}),
    target_resource_id: optionalString(operation.target_resource_id),
    target_resource_name: optionalString(operation.target_resource_name),
    image_tag: optionalString(operation.image_tag),
    internal,
    signal: optionalString(operation.signal),
    timeout_seconds: optionalNonNegativeInteger(operation.timeout_seconds, 'MCP 审批超时时间无效'),
    schedule: optionalString(operation.schedule),
    command: optionalString(operation.command),
    enabled: optionalBoolean(operation.enabled, 'MCP 审批启用状态无效'),
    file_session_id: optionalString(operation.file_session_id),
    target_file_session_id: optionalString(operation.target_file_session_id),
    host_name: optionalString(operation.host_name),
    target_host_name: optionalString(operation.target_host_name),
    remote_paths: remotePaths,
    remote_target: optionalString(operation.remote_target),
    local_paths: optionalStringArray(operation.local_paths, 'MCP 文件管理审批本机路径无效'),
    local_target: optionalString(operation.local_target),
    overwrite_policy: overwritePolicy as McpApprovalOperation['overwrite_policy'],
    mode: optionalString(operation.mode),
    lifecycle: optionalString(operation.lifecycle),
    bind_address: optionalString(operation.bind_address),
    target_address: optionalString(operation.target_address),
    group_name: optionalString(operation.group_name),
    shell: optionalString(operation.shell),
    description: optionalString(operation.description),
    tags: optionalStringArray(operation.tags, 'MCP 代码片段审批标签无效'),
    item_count: itemCount,
    ...deleteDetails,
    total_bytes: totalBytes,
    rule_count: ruleCount,
    non_atomic: nonAtomic,
    rename_mappings: renameMappings.map((mappingValue) => {
      const mapping = requireRecord(mappingValue, 'MCP 文件管理批量重命名映射项无效')
      return {
        source_name: requireString(mapping.source_name, 'MCP 文件管理批量重命名原名称缺失'),
        target_name: requireString(mapping.target_name, 'MCP 文件管理批量重命名新名称缺失'),
      }
    }),
  }
}

function decodeWorkflowWindows(value: unknown, kind: McpApprovalKind, action: string): McpApprovalOperation['workflow_windows'] {
  if (value === undefined) return undefined
  if (kind !== 'desktop_workflow' || action !== 'run' || !Array.isArray(value) || !value.length || value.length > 256) {
    throw new McpAccessProtocolError('MCP 窗口分组无效')
  }
  const ids = new Set<string>()
  return value.map(item => {
    const window = requireRecord(item, 'MCP 窗口分组无效')
    const scope_id = requireString(window.scope_id, 'MCP 窗口分组标识缺失')
    const mode = window.mode
    if (ids.has(scope_id) || typeof window.title !== 'string' ||
      mode !== 'window_observe' && mode !== 'window_read' && mode !== 'window_write' && mode !== 'window_control' ||
      window.title_match !== undefined && !['exact', 'contains', 'regex', 'any'].includes(String(window.title_match))) {
      throw new McpAccessProtocolError('MCP 窗口分组范围无效')
    }
    ids.add(scope_id)
    return { scope_id, scope_name: optionalString(window.scope_name), title: window.title, mode,
      application_id: optionalString(window.application_id), title_match: optionalString(window.title_match) }
  })
}
function validateDeleteApproval(operation: Pick<McpApprovalOperation,
  'recursive' | 'top_level_count' | 'file_count' | 'directory_count' | 'symlink_count' | 'item_count' | 'total_bytes' | 'remote_paths'
>) {
  const { recursive, top_level_count: topLevelCount, file_count: fileCount,
    directory_count: directoryCount, symlink_count: symlinkCount, item_count: itemCount } = operation
  if (recursive === undefined || topLevelCount === undefined || fileCount === undefined
    || directoryCount === undefined || symlinkCount === undefined || itemCount === undefined
    || operation.total_bytes === undefined) {
    throw new McpAccessProtocolError('MCP 文件管理删除审批摘要缺失')
  }
  // 顶层选择与递归展开总量分别校验，避免审批界面把目录内的删除范围漏报。
  if (topLevelCount === 0 || operation.remote_paths.length !== topLevelCount
    || new Set(operation.remote_paths).size !== topLevelCount) {
    throw new McpAccessProtocolError('MCP 文件管理删除顶层路径与项目数不一致')
  }
  if (operation.remote_paths.some((path) => !path.startsWith('/') || path === '/' || path.includes('\0'))) {
    throw new McpAccessProtocolError('MCP 文件管理删除路径无效')
  }
  if (itemCount !== fileCount + directoryCount + symlinkCount || itemCount < topLevelCount
    || (!recursive && itemCount !== topLevelCount)) {
    throw new McpAccessProtocolError('MCP 文件管理删除分类数量与总数不一致')
  }
}

const approvalOperationMissingMessage: Record<Exclude<McpApprovalKind, 'command'>, string> = {
  external_tool: '外部工具审批操作缺失',
  local_tool: '本地工具审批操作缺失',
  screen_analysis: 'MCP 分析记录审批操作缺失',
  desktop_workflow: 'MCP 桌面脚本审批操作缺失',
  desktop: 'MCP 桌面控制审批操作缺失',
  files: 'MCP 文件管理审批操作缺失',
  remoteops: 'MCP 远程运维审批操作缺失',
  forwarding: 'MCP 端口转发审批操作缺失',
  mount: 'MCP 挂载审批操作缺失',
  environment: 'MCP 执行环境审批操作缺失',
  snippet: 'MCP 代码片段审批操作缺失',
}
