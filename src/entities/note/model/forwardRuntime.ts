import type {ForwardMode} from '#entities/forward'
import {createContext} from 'react'

export interface NoteForwardSource {
  note_id: string
  revision: number
  block_digest: string
}

export interface NoteForwardPreview {
  version: string
  name: string
  mode: ForwardMode
  ssh_profile_id: string
  ssh_profile_name: string
  ssh_host: string
  bind_host: string
  bind_port: number
  target_host?: string
  target_port?: number
}

export interface NoteForwardReceipt {
  operation_id: string
  instance_id?: string
  error_code?: string
}

export interface NoteForwardTask {
  status: string
  mode?: ForwardMode
  bound_address?: string
}

type NoteForwardAction = 'start' | 'stop'

export interface NoteForwardGateway {
  preview(source: NoteForwardSource): Promise<NoteForwardPreview>
  start(source: NoteForwardSource, version: string, operation: string): Promise<NoteForwardReceipt>
  stop(id: string, operation: string): Promise<NoteForwardReceipt>
  receipt(operation: string, action: NoteForwardAction): Promise<NoteForwardReceipt | undefined>
  task(id: string): Promise<NoteForwardTask>
}

type Operation = {
  key: string
  operation: string
  action: NoteForwardAction
  status: 'submitting' | 'pending' | 'accepted' | 'rejected' | 'unconfirmed'
  instance?: string
  error?: string
}

export function noteForwardError(reason: unknown) {
  if (reason && typeof reason === 'object' && 'code' in reason && typeof reason.code === 'string') {
    return reason.code.toLowerCase()
  }
  return ''
}

// 启动仍校验笔记版本。正文其他段落改变时，原转发块继续跟踪已确认的实例。
export const noteForwardKey = (source: NoteForwardSource) => JSON.stringify([source.note_id, source.block_digest])

const definitiveErrors = new Set([
  'remote_resource_forbidden', 'remote_profile_changed', 'validation_error', 'not_found',
  'service_operation_conflict', 'ssh_access_profile_not_found', 'remote_operation_conflict', 'forward_state_changed',
])
const stopObservedStatuses = new Set(['stopping', 'cleanup_pending', 'stopped', 'failed'])

export class NoteForwardRuntime {
  private listeners = new Set<() => void>()
  private operations = new Map<string, Operation>()
  private reconciling?: Operation
  private access = 0

  constructor(readonly gateway: NoteForwardGateway) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {this.listeners.delete(listener)}
  }

  get = (key: string) => this.operations.get(key)

  accessVersion = () => this.access

  pending = () => Array.from(this.operations.values()).find(value => value.status === 'pending' || value.status === 'submitting')

  private put(value: Operation) {
    this.operations.delete(value.key)
    this.operations.set(value.key, value)
    if (this.operations.size > 64) this.operations.delete(this.operations.keys().next().value!)
    for (const listener of this.listeners) listener()
  }

  invalidate() {
    this.access++
    this.operations.clear()
    for (const listener of this.listeners) listener()
  }

  dismissPending(operation: string) {
    const value = this.pending()
    if (value?.status === 'pending' && value.operation === operation) this.put({...value, status: 'unconfirmed'})
  }

  private settle(value: Operation, receipt: NoteForwardReceipt) {
    if (this.get(value.key) !== value) return
    const error = receipt.error_code?.toLowerCase()
    const matchingInstance = receipt.instance_id && (value.action === 'start' || receipt.instance_id === value.instance)
    if (receipt.operation_id !== value.operation || (!error && !matchingInstance)) {
      if (value.status === 'submitting') this.put({...value, status: 'pending'})
      return
    }
    const rejected = error && !(value.action === 'stop' && error === 'forward_not_found')
    this.put({
      ...value,
      status: rejected ? 'rejected' : 'accepted',
      error: rejected ? error : undefined,
      instance: value.action === 'start' && !rejected ? receipt.instance_id : value.instance,
    })
  }

  async start(source: NoteForwardSource, version: string) {
    if (this.pending()) return
    const value: Operation = {key: noteForwardKey(source), operation: crypto.randomUUID(), action: 'start', status: 'submitting'}
    await this.submit(value, () => this.gateway.start(source, version, value.operation))
  }

  async stop(source: NoteForwardSource, instance: string) {
    const key = noteForwardKey(source)
    if (!instance || this.pending() || this.get(key)?.instance !== instance) return
    const value: Operation = {key, operation: crypto.randomUUID(), action: 'stop', status: 'submitting', instance}
    await this.submit(value, () => this.gateway.stop(instance, value.operation))
  }

  private async submit(value: Operation, request: () => Promise<NoteForwardReceipt>) {
    this.put(value)
    try {
      this.settle(value, await request())
    } catch (reason) {
      if (this.get(value.key) !== value) return
      const code = noteForwardError(reason)
      const uncertain = reason && typeof reason === 'object' && 'uncertain' in reason && reason.uncertain === true
      if (!uncertain && value.action === 'stop' && code === 'forward_not_found') {
        this.put({...value, status: 'accepted'})
        return
      }
      const rejected = !uncertain && definitiveErrors.has(code)
      this.put({...value, status: rejected ? 'rejected' : 'pending', error: rejected ? code : undefined})
    }
  }

  async reconcile() {
    const value = this.pending()
    if (!value || this.reconciling === value || value.status !== 'pending') return
    this.reconciling = value
    try {
      try {
        const receipt = await this.gateway.receipt(value.operation, value.action)
        if (receipt) this.settle(value, receipt)
      } catch {
        // 回执不可用时，停止请求仍可通过原实例的状态核对。
      }
      if (value.action === 'stop' && value.instance && this.get(value.key) === value) {
        try {
          const task = await this.gateway.task(value.instance)
          if (stopObservedStatuses.has(task.status) && this.get(value.key) === value) this.put({...value, status: 'accepted'})
        } catch (reason) {
          if (noteForwardError(reason) === 'forward_not_found' && this.get(value.key) === value) {
            this.put({...value, status: 'accepted'})
          }
        }
      }
    } finally {
      if (this.reconciling === value) this.reconciling = undefined
    }
  }
}

export const NoteForwardContext = createContext<{
  runtime: NoteForwardRuntime
  device: string
  remote: boolean
  canWrite: boolean
  openTask: (id?: string) => void
} | undefined>(undefined)
