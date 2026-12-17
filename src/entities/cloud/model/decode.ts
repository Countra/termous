import type { CloudConflict, CloudDevice, CloudDeviceManagementPage, CloudEvent, CloudManagedDevice, CloudPreview, CloudRekeyStatus, CloudSession, CloudStatus } from '#common/contracts'
import { normalizeDevicePlatform } from './devicePlatform.ts'
import type { CloudProfile, CloudQRLogin } from '#common/contracts'
import type { CloudSessionEntry, CloudSessionPage } from '#common/contracts'
import { cloudAccountAreas } from '#common/contracts'
import { observeCloudTime } from './deadline.ts'

export function decodeCloudProfile(value: unknown): CloudProfile {
  const r = record(value)
  const revision = text(r.revision, 19)
  const avatar = text(r.avatar, 349550)
  if (!/^(0|[1-9]\d*)$/.test(revision) || BigInt(revision) > 9223372036854775807n) throw new Error('CLOUD_RESPONSE_INVALID')
  if (avatar && !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)) throw new Error('CLOUD_RESPONSE_INVALID')
  return { user_id: text(r.user_id), name: text(r.name, 128), bio: text(r.bio, 400), organization: text(r.organization, 200), avatar, revision, updated_at: r.updated_at === null ? null : date(r.updated_at) }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('CLOUD_RESPONSE_INVALID')
  return value as Record<string, unknown>
}
function text(value: unknown, max = 1024): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('CLOUD_RESPONSE_INVALID')
  return value
}
function optional(value: unknown): string | undefined { return value === undefined ? undefined : text(value) }
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('CLOUD_RESPONSE_INVALID')
  return value
}
function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('CLOUD_RESPONSE_INVALID')
  return value
}
function choice<const T extends string>(value: unknown, choices: readonly T[]): T {
  if (!choices.includes(value as T)) throw new Error('CLOUD_RESPONSE_INVALID')
  return value as T
}
function date(value: unknown): string {
  const result = text(value)
  if (!Number.isFinite(Date.parse(result))) throw new Error('CLOUD_RESPONSE_INVALID')
  return result
}
export function decodeCloudList<T>(value: unknown, decode: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > 10_000) throw new Error('CLOUD_RESPONSE_INVALID')
  return value.map(decode)
}
export function decodeCloudStatus(value: unknown): CloudStatus {
  const r = record(value)
  return {
    qr_login: r.qr_login === undefined ? undefined : decodeCloudQRLogin(r.qr_login),
    generation: text(r.generation), revision: integer(r.revision), configured: boolean(r.configured), authenticated: boolean(r.authenticated),
    phase: choice(r.phase, ['unconfigured', 'unavailable', 'signed_out', 'ready', 'blocked', 'syncing']),
    binding_id: optional(r.binding_id), current_session_id: optional(r.current_session_id), origin: optional(r.origin), error_code: optional(r.error_code),
    email: optional(r.email), user_id: optional(r.user_id), device_id: optional(r.device_id), workspace_id: optional(r.workspace_id), key_epoch: optional(r.key_epoch),
    device_status: r.device_status === undefined ? undefined : choice(r.device_status, ['pending', 'active', 'revoked']),
    confirmed: boolean(r.confirmed), auto_sync: boolean(r.auto_sync), pending: integer(r.pending), conflicts: integer(r.conflicts),
    ...(r.notes_preview_required === undefined ? {} : {notes_preview_required: boolean(r.notes_preview_required)}),
    ...(r.notes_error_code === undefined ? {} : {notes_error_code: optional(r.notes_error_code)}),
    last_success: r.last_success === undefined ? undefined : date(r.last_success),
  }
}

export function decodeCloudQRLogin(value: unknown): CloudQRLogin {
  const r = record(value)
  const revision = text(r.revision, 19)
  const pairing = text(r.pairing_code, 6)
  const code = optional(r.qr_code)
  if ((revision && !/^[1-9]\d*$/.test(revision)) || (pairing && !/^\d{6}$/.test(pairing)) || (code && !code.startsWith('termous://qr-login?'))) throw new Error('CLOUD_RESPONSE_INVALID')
  return { id: text(r.id, 128), state: choice(r.state, ['pending', 'scanned', 'preparing', 'ready', 'approved', 'issued', 'completed', 'expired', 'cancelled', 'rejected', 'invalidated']), revision, qr_code: code, pairing_code: pairing, expires_at: date(r.expires_at), remaining_seconds: integer(r.remaining_seconds), error_code: optional(r.error_code) }
}
export function decodeCloudEvent(value: unknown): CloudEvent {
  const r = record(value)
  return {
    type: choice(r.type, ['snapshot', 'status', 'resync', 'datasets', 'security', 'account']), status: decodeCloudStatus(r.status),
    datasets: r.datasets === undefined ? undefined : decodeCloudList(r.datasets, (v) => text(v, 64)),
    changes: r.changes === undefined ? undefined : decodeCloudList(r.changes, (v) => choice(v, cloudAccountAreas)),
    operations: r.operations === undefined ? undefined : decodeCloudList(r.operations, (v) => text(v, 128)),
  }
}
export function decodeCloudDevice(value: unknown): CloudDevice {
  const r = record(value)
  const revision = r.name_revision === undefined ? undefined : text(r.name_revision, 19)
  if (revision !== undefined && (!/^(0|[1-9]\d*)$/.test(revision) || BigInt(revision) > 9223372036854775807n)) throw new Error('CLOUD_RESPONSE_INVALID')
  return { ...decodeManagedDevice(r), user_id: text(r.user_id), name_revision: revision, signing_key: text(r.signing_key), recipient: text(r.recipient) }
}
function decodeManagedDevice(value: unknown): CloudManagedDevice {
  const r = record(value)
  return { id: text(r.id), platform: normalizeDevicePlatform(r.platform === undefined ? undefined : text(r.platform, 64)), name: text(r.name), status: choice(r.status, ['pending', 'active', 'revoked']), created_at: date(r.created_at), last_active_at: r.last_active_at === undefined ? undefined : date(r.last_active_at), membership_cleanup: r.membership_cleanup === undefined ? undefined : boolean(r.membership_cleanup) }
}
export function decodeCloudDeviceManagement(value: unknown): CloudDeviceManagementPage {
  const r = record(value)
  return { items: decodeCloudList(r.items, decodeManagedDevice), next: text(r.next, 128), has_more: boolean(r.has_more) }
}
export function decodeCloudSession(value: unknown): CloudSession {
  const r = record(value)
  return { id: text(r.id), device_id: text(r.device_id), created_at: date(r.created_at), expires_at: date(r.expires_at), revoked: boolean(r.revoked) }
}

function decodeSessionEntry(value: unknown): CloudSessionEntry {
  const r = record(value)
  const platform = text(r.platform, 64)
  const id = text(r.id, 128)
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('CLOUD_RESPONSE_INVALID')
  return {
    id,
    kind: choice(r.kind, ['client', 'browser']),
    device_id: text(r.device_id, 128),
    device_name: optional(r.device_name),
    client_version: r.client_version === undefined ? undefined : text(r.client_version, 64),
    platform: platform === 'ios' ? platform : normalizeDevicePlatform(platform),
    login_ip: r.login_ip === undefined ? undefined : text(r.login_ip, 45),
    created_at: date(r.created_at),
    expires_at: date(r.expires_at),
    valid_until: r.valid_until === undefined ? undefined : date(r.valid_until),
    ended_at: r.ended_at === undefined ? undefined : date(r.ended_at),
    history_expires_at: r.history_expires_at === undefined ? undefined : date(r.history_expires_at),
    state: choice(r.state, ['active', 'revoked', 'expired']),
    current: boolean(r.current),
  }
}

export function decodeCloudSessionPage(value: unknown): CloudSessionPage {
  const r = record(value)
  const next = text(r.next, 512)
  const hasMore = boolean(r.has_more)
  if (hasMore !== Boolean(next) || !Array.isArray(r.items) || r.items.length > 100 || (hasMore && r.items.length === 0)) throw new Error('CLOUD_RESPONSE_INVALID')
  const items = r.items.map(decodeSessionEntry)
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error('CLOUD_RESPONSE_INVALID')
  return observeCloudTime({ items, next, has_more: hasMore, server_time: date(r.server_time) })
}
export function decodeCloudPreview(value: unknown): CloudPreview {
  const r = record(value)
  return { id: text(r.id), generation: text(r.generation), blocked: boolean(r.blocked), error_code: optional(r.error_code), items: decodeCloudList(r.items, (item) => {
    const i = record(item)
    return { dataset: text(i.dataset), upload: integer(i.upload), download: integer(i.download), delete: integer(i.delete), conflicts: integer(i.conflicts) }
  }) }
}
export function decodeCloudConflict(value: unknown): CloudConflict {
  const r = record(value)
  return { id: text(r.id), dataset: text(r.dataset), object_id: text(r.object_id), name: text(r.name), local_deleted: boolean(r.local_deleted), remote_deleted: boolean(r.remote_deleted), reason: optional(r.reason) }
}
export function decodeCloudRekey(value: unknown): CloudRekeyStatus {
  const r = record(value)
  return { id: optional(r.id), status: choice(r.status, ['', 'staging', 'complete', 'cancelled', 'expired']), completed: integer(r.completed), total: integer(r.total) }
}
