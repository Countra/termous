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
  scheme?: 'http' | 'https'
  path?: string
}

export interface NoteForwardReceipt {
  operation_id: string
  instance_id?: string
  error_code?: string
}

export interface NoteForwardTask {
  status: string
  bound_address?: string
  error_code?: string
}

export interface NoteForwardGateway {
  preview(source: NoteForwardSource): Promise<NoteForwardPreview>
  start(source: NoteForwardSource, version: string, operation: string): Promise<NoteForwardReceipt>
  receipt(operation: string): Promise<NoteForwardReceipt>
  task(id: string): Promise<NoteForwardTask>
}

type Operation = {
  key: string
  operation: string
  status: 'submitting' | 'pending' | 'accepted' | 'rejected' | 'unconfirmed'
  instance?: string
  error?: string
}

function noteForwardError(reason: unknown) {
  if (reason && typeof reason === 'object' && 'code' in reason && typeof reason.code === 'string') {
    return reason.code.toLowerCase()
  }
  return ''
}

export const noteForwardKey = (source: NoteForwardSource) => JSON.stringify([source.note_id, source.revision, source.block_digest])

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
    if (receipt.operation_id !== value.operation || !receipt.instance_id && !receipt.error_code) {
      if (value.status === 'submitting') this.put({...value, status: 'pending'})
    } else {
      this.put({...value, status: receipt.error_code ? 'rejected' : 'accepted', error: receipt.error_code, instance: receipt.instance_id})
    }
  }

  async start(source: NoteForwardSource, version: string) {
    if (this.pending()) return
    const value: Operation = {key: noteForwardKey(source), operation: crypto.randomUUID(), status: 'submitting'}
    this.put(value)
    try {
      this.settle(value, await this.gateway.start(source, version, value.operation))
    } catch (reason) {
      if (this.get(value.key) !== value) return
      const code = noteForwardError(reason)
      const uncertain = reason && typeof reason === 'object' && 'uncertain' in reason && reason.uncertain === true
      const rejected = !uncertain && ['remote_resource_forbidden', 'remote_profile_changed', 'validation_error', 'not_found',
        'service_operation_conflict', 'ssh_access_profile_not_found', 'remote_operation_conflict'].includes(code)
      this.put({...value, status: rejected ? 'rejected' : 'pending', error: rejected ? code : undefined})
    }
  }

  async reconcile() {
    const value = this.pending()
    if (!value || this.reconciling === value || value.status !== 'pending') return
    this.reconciling = value
    try {
      this.settle(value, await this.gateway.receipt(value.operation))
    } catch {
      // 回执读取失败无法判断原操作结果，等待下一次核对或用户结束核对。
    } finally {
      if (this.reconciling === value) this.reconciling = undefined
    }
  }
}

export const NoteForwardContext = createContext<{
  runtime: NoteForwardRuntime
  device: string
  remote: boolean
  canStart: boolean
  openTask: (id?: string) => void
} | undefined>(undefined)
