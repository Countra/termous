import type { ElementAction, ElementSelector, ElementWrite, HostDesktopSource, HostDesktopTarget, WindowResolveQuery, WindowResolution } from '#common/contracts'
import type { Preview, Region, Snapshot } from './snapshot'

export interface ElementStep {
  selector: ElementSelector
  value?: string
  expected_value?: string
  action?: ElementAction
}

export type ElementDelivery = 'not_dispatched' | 'delivered' | 'confirmed' | 'uncertain'

export interface ElementOperation {
  client_request_id: string
  pending?: boolean
  delivery?: ElementDelivery
  reason?: string
}

export interface ElementStepResult {
  has_value?: boolean
  matched?: boolean
  delivery?: ElementDelivery
}

export interface ElementNode { parent: number; role: string; name: string; native_id?: string; states?: string[] }
export interface ElementInspection {
  nodes: ElementNode[]
  truncated: boolean
  preview_only?: boolean
  highlights?: Record<string, Region>
}

export interface ElementSnapshot extends Snapshot { screenshotID: string }

export interface WorkflowElementGateway {
  sources(signal?: AbortSignal): Promise<HostDesktopSource[]>
  resolveWindows?(queries: WindowResolveQuery[], signal?: AbortSignal): Promise<WindowResolution[]>
  open(target: HostDesktopTarget): Promise<Preview>
  close(id: string): Promise<void>
  inspect(id: string, screenshotID?: string, signal?: AbortSignal): Promise<ElementInspection>
  resolve(id: string, selector: ElementSelector, signal?: AbortSignal): Promise<void>
  read(id: string, selector: ElementSelector, signal?: AbortSignal): Promise<{ value: string | null }>
  write(id: string, input: ElementWrite): Promise<ElementOperation>
  receipt(id: string, requestID: string, signal?: AbortSignal): Promise<ElementOperation>
  capture(id: string, signal?: AbortSignal): Promise<ElementSnapshot>
}
