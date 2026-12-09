import { validCodingAgentEngineId } from '#common/coding-agent'

export type NotificationKind = 'agent' | 'file' | 'approval' | 'cloud' | 'coding_agent'
export type NotificationOutcome = 'success' | 'failed' | 'partial' | 'uncertain' | 'attention' | 'stopped'

const transferCompletionOperations = ['share_received', 'direct_received', 'direct_sent'] as const
export type TransferCompletionOperation = typeof transferCompletionOperations[number]
export type TransferCompletionTarget = {
  kind: 'device_transfer'; operation: TransferCompletionOperation; scope: string; transfer_id: string
}

export function isTransferCompletionOperation(value: unknown): value is TransferCompletionOperation {
  return transferCompletionOperations.some(operation => operation === value)
}

export function isTransferNoticeScope(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

export interface NotificationMessage {
  coding_agent?: { engine: string; data_source_id: string; generation: string; session_id: string; turn_id?: string; interaction_id?: string }
  remote?: { account: string; device_id: string; device_name: string; instance_id: string; approval_id?: string }
  id: string
  sequence: number
  kind: NotificationKind
  outcome: NotificationOutcome
  occurred_at: string
  source_id: string
  session_id?: string
  session_title?: string
  preview?: string
  source_name?: string
  target_count?: number
  expires_at?: string
  operation: string
  transfer_scope?: string
  authorization_id?: string
  authorization_kind?: 'approval' | 'recovery' | 'enablement'
  name?: string
  completed_files: number
  total_files: number
  skipped_items: number
  transferred_bytes?: number
  total_bytes?: number
  native_eligible: boolean
  read: boolean
}

export interface NotificationPage {
  items: NotificationMessage[]
  watermark: number
  unread_count: number
  next_before: number
  transfer_scope?: string
}

export type NotificationMutation = { ids: string[] } | { watermark: number; transfer_scope?: string }

export type NotificationEvent =
  | { type: 'snapshot'; page: NotificationPage }
  | { type: 'upsert'; message: NotificationMessage }

export type NotificationTarget =
  | { kind: 'coding_agent'; engine_id?: string; source_id: string; session_id: string }
  | { kind: 'remote_agent'; account: string; device_id: string; device_name: string; session_id: string; approval_id?: string }
  | { kind: 'agent'; session_id: string }
  | { kind: 'transfer'; transfer_id: string }
  | TransferCompletionTarget
  | { kind: 'approval'; approval_id: string }
  | { kind: 'cloud'; binding_id: string; tab: 'sync' | 'devices' | 'security'; authorization?: { id: string; kind: 'approval' | 'recovery' | 'enablement' } }
  | { kind: 'centre'; filter: NotificationKind }

export interface NotificationActivation {
  id: string
  target: NotificationTarget
  messages: NotificationMessage[]
}

export interface NotificationPreferences { enabled: boolean; agent: boolean; file: boolean; approval: boolean; cloud: boolean; coding_agent?: boolean }
export interface NotificationCapabilities {
  supported: boolean
  preferences: NotificationPreferences
}

export interface NotificationBridge {
  pending(): Promise<NotificationActivation[]>
  acknowledge(id: string): Promise<void>
  onActivation(callback: () => void): () => void
}

export const notificationIPCChannels = {
  pending: 'notifications:pending', acknowledge: 'notifications:acknowledge',
  activation: 'notifications:activation',
} as const

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('NOTIFICATION_INVALID')
  return value as Record<string, unknown>
}
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('NOTIFICATION_INVALID')
  return value
}
function text(value: unknown, max = 256): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('NOTIFICATION_INVALID')
  return value
}
function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('NOTIFICATION_INVALID')
  return value
}
function summary(value: unknown, max: number): string {
  const result = text(value, max * 2)
  if (Array.from(result).length > max || /[\p{Cc}\p{Cf}]/u.test(result)) throw new Error('NOTIFICATION_INVALID')
  return result
}
export function decodeNotification(value: unknown): NotificationMessage {
  const r = record(value)
  if (r.kind !== 'agent' && r.kind !== 'file' && r.kind !== 'approval' && r.kind !== 'cloud' && r.kind !== 'coding_agent') throw new Error('NOTIFICATION_INVALID')
  if (r.outcome !== 'success' && r.outcome !== 'failed' && r.outcome !== 'partial' && r.outcome !== 'uncertain' && r.outcome !== 'attention' && r.outcome !== 'stopped') throw new Error('NOTIFICATION_INVALID')
  if (r.outcome === 'stopped' && r.kind !== 'coding_agent') throw new Error('NOTIFICATION_INVALID')
  if ((r.kind === 'approval' && r.outcome !== 'attention') || (r.kind !== 'approval' && r.kind !== 'cloud' && r.kind !== 'coding_agent' && r.outcome === 'attention')) throw new Error('NOTIFICATION_INVALID')
  let codingAgent: NotificationMessage['coding_agent']
  if (r.kind === 'coding_agent') {
    const c = record(r.coding_agent)
    if (!validCodingAgentEngineId(c.engine) || c.data_source_id !== r.source_id || c.session_id !== r.session_id || r.remote !== undefined) throw new Error('NOTIFICATION_INVALID')
    codingAgent = { engine: c.engine, data_source_id: text(c.data_source_id, 128), generation: text(c.generation, 128), session_id: text(c.session_id, 128), ...(c.turn_id === undefined ? {} : { turn_id: text(c.turn_id, 128) }), ...(c.interaction_id === undefined ? {} : { interaction_id: text(c.interaction_id, 128) }) }
  } else if (r.coding_agent !== undefined) throw new Error('NOTIFICATION_INVALID')
  const occurred = text(r.occurred_at)
  if (!Number.isFinite(Date.parse(occurred))) throw new Error('NOTIFICATION_INVALID')
  const id = text(r.id), source = text(r.source_id, 128)
  if (!id || !source) throw new Error('NOTIFICATION_INVALID')
  const transferScope = r.transfer_scope === undefined ? undefined : text(r.transfer_scope, 64)
  const transferCompletion = isTransferCompletionOperation(r.operation)
  if ((transferScope !== undefined || transferCompletion) && (r.kind !== 'file' || r.outcome !== 'success' ||
      !transferCompletion || r.remote !== undefined || !isTransferNoticeScope(transferScope) || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(source))) {
    throw new Error('NOTIFICATION_INVALID')
  }
  const expires = r.expires_at === undefined ? undefined : text(r.expires_at)
  const authorizationId = r.authorization_id === undefined ? undefined : text(r.authorization_id, 128)
  const authorizationKind = r.authorization_kind
  if (authorizationKind !== undefined && authorizationKind !== 'approval' && authorizationKind !== 'recovery' && authorizationKind !== 'enablement') throw new Error('NOTIFICATION_INVALID')
  if (authorizationId !== undefined || authorizationKind !== undefined) {
    if (r.kind !== 'cloud' || !authorizationId || !authorizationKind) throw new Error('NOTIFICATION_INVALID')
  }
  if (authorizationId && !/^[a-zA-Z0-9_-]{1,128}$/.test(authorizationId)) throw new Error('NOTIFICATION_INVALID')
  if ((expires !== undefined && !Number.isFinite(Date.parse(expires))) || (r.kind === 'approval' && (!expires || Date.parse(expires) <= Date.parse(occurred)))) throw new Error('NOTIFICATION_INVALID')
  return {
    ...(codingAgent ? { coding_agent: codingAgent } : {}),
    ...(r.remote === undefined ? {} : { remote: decodeRemoteSource(r.remote) }),
    id, source_id: source, kind: r.kind, outcome: r.outcome, occurred_at: occurred,
    sequence: integer(r.sequence), operation: text(r.operation),
    ...(transferScope === undefined ? {} : { transfer_scope: transferScope }),
    authorization_id: authorizationId, authorization_kind: authorizationKind,
    ...(r.session_id === undefined ? {} : { session_id: text(r.session_id, 128) }),
    ...(r.name === undefined ? {} : { name: text(r.name) }),
    ...(r.session_title === undefined ? {} : { session_title: summary(r.session_title, 80) }),
    ...(r.preview === undefined ? {} : { preview: summary(r.preview, 160) }),
    ...(r.source_name === undefined ? {} : { source_name: summary(r.source_name, 80) }),
    ...(expires === undefined ? {} : { expires_at: expires }),
    ...(r.target_count === undefined ? {} : { target_count: integer(r.target_count) }),
    ...(r.transferred_bytes === undefined ? {} : { transferred_bytes: integer(r.transferred_bytes) }),
    ...(r.total_bytes === undefined ? {} : { total_bytes: integer(r.total_bytes) }),
    completed_files: integer(r.completed_files), total_files: integer(r.total_files),
    skipped_items: integer(r.skipped_items), native_eligible: boolean(r.native_eligible), read: boolean(r.read),
  }
}

function decodeRemoteSource(value: unknown): NonNullable<NotificationMessage['remote']> {
  const r = record(value)
  const account = text(r.account, 128), device = text(r.device_id, 128), instance = text(r.instance_id, 128)
  const approval = r.approval_id === undefined ? undefined : text(r.approval_id, 128)
  if (![account, device, instance, ...(approval ? [approval] : [])].every(value => /^[a-zA-Z0-9_-]{1,128}$/.test(value))) throw new Error('NOTIFICATION_INVALID')
  return { account, device_id: device, instance_id: instance, device_name: summary(r.device_name, 80), approval_id: approval }
}
export function decodeNotificationPage(value: unknown): NotificationPage {
  const r = record(value)
  if (!Array.isArray(r.items) || r.items.length > 1000) throw new Error('NOTIFICATION_INVALID')
  const scope = r.transfer_scope
  if (scope !== undefined && !isTransferNoticeScope(scope)) throw new Error('NOTIFICATION_INVALID')
  return { items: r.items.map(decodeNotification), watermark: integer(r.watermark), unread_count: integer(r.unread_count), next_before: integer(r.next_before),
    ...(scope === undefined ? {} : { transfer_scope: scope }) }
}
export function decodeNotificationEvent(value: unknown): NotificationEvent {
  const r = record(value)
  if (r.type === 'snapshot') return { type: r.type, page: decodeNotificationPage(r.page) }
  if (r.type === 'upsert') return { type: r.type, message: decodeNotification(r.message) }
  throw new Error('NOTIFICATION_INVALID')
}
export function validateNotificationPreferences(value: unknown): NotificationPreferences {
  const r = record(value)
  if (Object.keys(r).some((key) => !['enabled', 'agent', 'file', 'approval', 'cloud', 'coding_agent'].includes(key))) throw new Error('NOTIFICATION_PREFERENCES_INVALID')
  // 已保存的偏好缺少新增类别时沿用默认开启策略。
  return { enabled: boolean(r.enabled), agent: boolean(r.agent), file: boolean(r.file), approval: r.approval === undefined ? true : boolean(r.approval), cloud: r.cloud === undefined ? true : boolean(r.cloud), coding_agent: r.coding_agent === undefined ? true : boolean(r.coding_agent) }
}

export function notificationTarget(message: NotificationMessage): NotificationTarget {
  if (message.kind === 'coding_agent' && message.coding_agent) return { kind: 'coding_agent', engine_id: message.coding_agent.engine, source_id: message.coding_agent.data_source_id, session_id: message.coding_agent.session_id }
  if (message.remote) return message.session_id ? { kind: 'remote_agent', account: message.remote.account, device_id: message.remote.device_id, device_name: message.remote.device_name, session_id: message.session_id, approval_id: message.remote.approval_id } : { kind: 'centre', filter: 'agent' }
  if (message.kind === 'cloud') return { kind: 'cloud', binding_id: message.source_id, tab: message.authorization_id && message.authorization_kind || message.operation.startsWith('cloud_device') ? 'devices' : ['cloud_rekey', 'cloud_auth', 'cloud_security', 'cloud_recovery'].includes(message.operation) ? 'security' : 'sync', authorization: message.authorization_id && message.authorization_kind ? { id: message.authorization_id, kind: message.authorization_kind } : undefined }
  if (message.kind === 'approval') return { kind: 'approval', approval_id: message.source_id }
  if (message.kind === 'agent') return message.session_id ? { kind: 'agent', session_id: message.session_id } : { kind: 'centre', filter: 'agent' }
  if (message.kind === 'file' && message.transfer_scope && isTransferCompletionOperation(message.operation)) {
    return { kind: 'device_transfer', operation: message.operation, scope: message.transfer_scope, transfer_id: message.source_id }
  }
  return { kind: 'transfer', transfer_id: message.source_id }
}

export function notificationText(message: NotificationMessage, language: string): { title: string; body: string; subject: string; summary: string } {
  const zh = language.startsWith('zh')
  if (message.kind === 'file' && isTransferCompletionOperation(message.operation)) {
    const titles: Record<TransferCompletionOperation, [string, string]> = {
      share_received: ['共享文件已保存', 'Shared files saved'],
      direct_received: ['直传文件已接收', 'Direct transfer received'],
      direct_sent: ['直传文件已送达', 'Direct transfer delivered'],
    }
    const title = titles[message.operation][zh ? 0 : 1]
    const subject = message.name || (zh ? '文件传输' : 'File transfer')
    const count = message.total_files
    const summary = [count ? (zh ? `${count} 个文件` : `${count} ${count === 1 ? 'file' : 'files'}`) : '',
      message.total_bytes ? formatBytes(message.total_bytes) : ''].filter(Boolean).join(' · ')
    return { title, subject, summary, body: summary ? `${subject}\n${summary}` : subject }
  }
  if (message.kind === 'coding_agent') {
    const labels: Record<NotificationOutcome, [string, string]> = { success: ['本轮完成', 'Turn completed'], failed: ['本轮失败', 'Turn failed'], partial: ['部分完成', 'Partially completed'], uncertain: ['结果待确认', 'Outcome unknown'], attention: ['需要处理', 'Needs attention'], stopped: ['本轮已停止', 'Turn stopped'] }
    const summary = labels[message.outcome][zh ? 0 : 1]
    return { title: `Coding Agent · ${summary}`, subject: message.session_title || (message.coding_agent?.engine === 'codex' ? 'Codex' : message.coding_agent?.engine || 'Coding Agent'), summary, body: zh ? '打开会话查看详情' : 'Open the conversation for details' }
  }
  if (message.remote) {
    const subject = `${message.remote.device_name} · ${message.session_title || (zh ? 'AI 对话' : 'AI conversation')}`
    const body = message.kind === 'approval' ? (zh ? '需要审批' : 'Approval needed') : message.outcome === 'success' ? (zh ? '回复已完成' : 'Reply completed') : (zh ? '执行失败' : 'Task failed')
    return { title: subject, body, subject, summary: body }
  }
  if (message.kind === 'cloud') {
    const labels: Record<string, [string, string]> = { cloud_sync: ['云同步', 'Cloud sync'], cloud_device_request: ['设备授权有更新', 'Device authorization update'], cloud_recovery: ['云端恢复有更新', 'Cloud recovery update'], cloud_security: ['账号安全有更新', 'Account security update'], cloud_device_approve: ['设备批准', 'Device approval'], cloud_device_revoke: ['设备撤销', 'Device revocation'], cloud_rekey: ['密钥轮换', 'Key rotation'], cloud_auth: ['云账号需要重新登录', 'Cloud sign-in required'], cloud_conflicts: ['云同步有冲突待处理', 'Cloud sync conflicts need attention'] }
    const label = labels[message.operation] ?? ['云服务', 'Cloud service']
    const title = label[zh ? 0 : 1] + (message.outcome === 'attention' ? '' : zh ? message.outcome === 'success' ? '已完成' : '未完成' : message.outcome === 'success' ? ' completed' : ' incomplete')
    const body = zh ? '打开账号查看详情' : 'Open Account for details'
    return { title, body, subject: zh ? '云服务' : 'Cloud service', summary: body }
  }
  const operations: Record<string, [string, string]> = {
    run: ['AI 助手本轮任务', 'AI assistant task'], upload_file: ['文件上传', 'Upload'], upload_directory: ['文件夹上传', 'Folder upload'],
    download_file: ['文件下载', 'Download'], download_directory: ['文件夹下载', 'Folder download'],
    remote_copy: ['文件复制', 'File copy'], remote_move: ['文件移动', 'File move'],
  }
  const outcomes: Record<NotificationOutcome, [string, string]> = {
    stopped: ['已停止', 'stopped'],
    success: ['已完成', 'completed'], failed: ['失败', 'failed'], partial: ['部分完成', 'partially completed'], uncertain: ['结果待确认', 'result uncertain'], attention: ['待审批', 'awaiting approval'],
  }
  if (message.kind === 'approval') {
    const kinds: Record<string, [string, string]> = { desktop: ['桌面控制', 'Desktop control'], command: ['命令', 'Command'], files: ['文件操作', 'File operation'], remoteops: ['远程管理操作', 'Remote management'], forwarding: ['端口转发', 'Port forwarding'], snippet: ['命令片段', 'Snippet'] }
    const kind = kinds[message.operation] ?? ['操作', 'Operation']
    const subject = message.source_name || (zh ? 'AI 助手' : 'AI assistant')
    return { title: zh ? `有${kind[0]}待审批` : `${kind[1]} awaiting approval`, subject, summary: '', body: subject }
  }
  const label = operations[message.operation] ?? (message.kind === 'agent' ? operations.run : ['文件传输', 'File transfer'])
  const subject = message.kind === 'agent'
    ? message.session_title || (zh ? `会话 ${message.session_id?.slice(-8) ?? ''}` : `Session ${message.session_id?.slice(-8) ?? ''}`).trim()
    : message.name || (zh ? '文件传输任务' : 'File transfer task')
  const bytes = message.transferred_bytes ?? 0
  const totalBytes = message.total_bytes ?? 0
  const summary = message.kind === 'agent'
    ? message.preview || (zh ? '打开会话查看本轮任务详情' : 'Open the session for task details')
    : [message.total_files ? (zh ? `完成 ${message.completed_files} / ${message.total_files} 项` : `${message.completed_files} / ${message.total_files} items completed`) : (zh ? '查看传输详情' : 'View transfer details'),
      bytes || totalBytes ? (zh ? `已传输 ${formatBytes(bytes)}${totalBytes ? ` / ${formatBytes(totalBytes)}` : ''}` : `${formatBytes(bytes)}${totalBytes ? ` / ${formatBytes(totalBytes)}` : ''} transferred`) : '',
      message.skipped_items ? (zh ? `跳过 ${message.skipped_items} 项` : `${message.skipped_items} skipped`) : '',
      message.outcome === 'uncertain' ? (zh ? '请核对目标文件状态' : 'Check the destination file state') : ''].filter(Boolean).join(' · ')
  return {
    title: `${label[zh ? 0 : 1]}${zh ? '' : ' '}${outcomes[message.outcome][zh ? 0 : 1]}`,
    subject, summary, body: `${subject}\n${summary}`,
  }
}

function formatBytes(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  const index = bytes > 0 ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1) : 0
  const value = bytes / 1024 ** index
  return `${Number(value.toFixed(index ? 1 : 0))} ${units[index]}`
}
