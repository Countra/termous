import type { AppLanguage, AppTheme } from './application'
import { isHostDesktopTarget, type HostDesktopTarget } from './desktop-target.ts'
import type { RemoteDeviceIdentity } from './remote-connection-status'

export type DesktopControlTarget = HostDesktopTarget | {
  kind: 'protocol_session'
  protocol: { session_id: string; connection_generation: number; execution_generation?: number }
}
export interface DesktopControlPresentation {
  target: DesktopControlTarget
  reference: string
  source: string
  name: string
  active: boolean
  remote_device?: RemoteDeviceIdentity
}
export interface DesktopControlPoint { x: number; y: number }
export interface DesktopControlBounds extends DesktopControlPoint { width: number; height: number }
export interface DesktopWindowCursor extends DesktopControlPoint { media_source_id: string; topmost: boolean }
export interface DesktopWindowIndicator {
  control: DesktopControlPresentation
  activity?: boolean
  media_source_id: string
  topmost: boolean
  bounds: DesktopControlBounds
  pointer?: DesktopControlPoint
  cursor?: DesktopWindowCursor
}
export interface DesktopControlSnapshot {
  instance_id: string
  controls: DesktopControlPresentation[]
  window_indicator?: DesktopWindowIndicator
}
export interface DesktopControlReclaim { instance_id: string; target: DesktopControlTarget; reference: string }
export interface DesktopControlsGateway {
  subscribe(listener: (snapshot: DesktopControlSnapshot | null) => void): () => void
  reclaim(request: DesktopControlReclaim): Promise<void>
}
export interface DesktopIndicatorState {
  revision: number
  role: 'badge' | 'bar' | 'window' | 'cursor'
  theme: AppTheme
  language: AppLanguage
  control: DesktopControlPresentation | null
  instance_id: string
  badgeOnLeft?: boolean
  windowPointer?: DesktopControlPoint
}
// 浮层没有通用请求或输入能力；收回只能引用它已看到的当前状态。
export interface DesktopIndicatorBridge {
  state(): Promise<DesktopIndicatorState>
  subscribe(listener: (state: DesktopIndicatorState) => void): () => void
  reclaim(request: DesktopControlReclaim): Promise<void>
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max = 512): value is string => typeof value === 'string' && value.length <= max
export function isDesktopControlTarget(value: unknown): value is DesktopControlTarget {
  if (isHostDesktopTarget(value)) return true
  if (!record(value) || value.kind !== 'protocol_session' || !record(value.protocol)) return false
  const p = value.protocol
  return text(p.session_id, 128) && p.session_id.length > 0 && Number.isSafeInteger(p.connection_generation) && Number(p.connection_generation) > 0
    && (p.execution_generation === undefined || Number.isSafeInteger(p.execution_generation) && Number(p.execution_generation) >= 0)
}
export function isDesktopControlReclaim(value: unknown): value is DesktopControlReclaim {
  return record(value) && text(value.instance_id, 128) && value.instance_id.length > 0
    && text(value.reference, 64) && /^[a-f0-9]{64}$/.test(value.reference) && isDesktopControlTarget(value.target)
}
export function isDesktopControlSnapshot(value: unknown): value is DesktopControlSnapshot {
  return record(value) && text(value.instance_id, 128) && value.instance_id.length > 0
    && Array.isArray(value.controls) && value.controls.length <= 1024
    && value.controls.every(c => isPresentation(c, value.instance_id))
    && (value.window_indicator === undefined || isWindowIndicator(value.window_indicator, value.instance_id))
}
function isPresentation(value: unknown, instance: unknown): value is DesktopControlPresentation {
  return record(value) && isDesktopControlReclaim({ ...value, instance_id: instance })
    && text(value.source, 128) && text(value.name) && typeof value.active === 'boolean'
    && (value.remote_device === undefined || record(value.remote_device) && text(value.remote_device.id, 128) && value.remote_device.id.length > 0
      && (value.remote_device.name === undefined || text(value.remote_device.name))
      && (value.remote_device.platform === undefined || text(value.remote_device.platform, 128)))
}
function isWindowIndicator(value: unknown, instance: unknown): value is DesktopWindowIndicator {
  return record(value) && isPresentation(value.control, instance) && value.control.active
    && value.control.target.kind === 'host_desktop' && value.control.target.host.kind === 'window'
    && text(value.media_source_id, 32) && /^window:[1-9]\d{0,15}:0$/.test(value.media_source_id)
    && (value.activity === undefined || typeof value.activity === 'boolean') && typeof value.topmost === 'boolean'
    && isBounds(value.bounds) && (value.pointer === undefined || isPoint(value.pointer))
    && (value.cursor === undefined || record(value.cursor) && isPoint(value.cursor)
      && text(value.cursor.media_source_id, 32) && /^window:[1-9]\d{0,15}:0$/.test(value.cursor.media_source_id)
      && typeof value.cursor.topmost === 'boolean')
}
function isPoint(value: unknown): value is DesktopControlPoint {
  return record(value) && isInt32(value.x) && isInt32(value.y)
}
function isBounds(value: unknown): value is DesktopControlBounds {
  return record(value) && isPoint(value) && isInt32(value.width) && isInt32(value.height) && value.width > 0 && value.height > 0
}
function isInt32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
}
export function sameDesktopControl(request: DesktopControlReclaim, snapshot: DesktopControlSnapshot): boolean {
  return request.instance_id === snapshot.instance_id && snapshot.controls.some(c => c.reference === request.reference
    && desktopControlTargetKey(c.target) === desktopControlTargetKey(request.target))
}
export function desktopControlTargetKey(t: DesktopControlTarget): string {
  return t.kind === 'host_desktop' ? JSON.stringify([t.kind, t.instance_id, t.host.kind, t.host.id, t.host.generation])
    : JSON.stringify([t.kind, t.protocol.session_id, t.protocol.connection_generation, t.protocol.execution_generation ?? 0])
}
