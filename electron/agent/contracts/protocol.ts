import { isRecord, validGeneration, validRunID, validClientRequestID } from './validation.ts'
import { agentRuntimeProtocolVersion } from '#common/contracts'
import type { AgentSkillBundleSnapshot } from './skillBundle.ts'
import { isAgentSkillBundleSnapshot } from './skillBundle.ts'

export interface AgentWorkerStartMessage {
  integrations_version?: 3
  type: 'start'
  protocol_version: typeof agentRuntimeProtocolVersion
  core_base_url: string
  ticket: string
  run_id: string
  generation: number
  skills: AgentSkillBundleSnapshot
}

export interface AgentWorkerAbortMessage {
  type: 'abort'
  run_id: string
  generation: number
}

export interface AgentWorkerSteerMessage {
  type: 'steer'
  run_id: string
  generation: number
  client_request_id: string
  message: string
}

export type AgentWorkerInboundMessage =
  | { type: 'image_budget_rejected'; run_id: string; generation: number; request_id: string }
  | { type: 'image_budget_granted'; run_id: string; generation: number; request_id: string }
  | AgentWorkerStartMessage
  | AgentWorkerAbortMessage
  | AgentWorkerSteerMessage

export interface AgentWorkerStartedMessage {
  type: 'started'
  protocol_version: typeof agentRuntimeProtocolVersion
  run_id: string
  generation: number
}

export interface AgentWorkerSettledMessage {
  type: 'settled'
  protocol_version: typeof agentRuntimeProtocolVersion
  run_id: string
  generation: number
  outcome: 'completed' | 'cancelled' | 'failed'
}

export interface AgentWorkerFatalMessage {
  type: 'fatal'
  protocol_version: typeof agentRuntimeProtocolVersion
  run_id: string
  generation: number
  category: 'bootstrap_failed' | 'runtime_failed'
  error_code?: AgentWorkerBootstrapErrorCode
}

export type AgentWorkerBootstrapErrorCode =
  | 'AGENT_RUNTIME_BOOTSTRAP_FAILED'
  | 'AGENT_RUNTIME_BOOTSTRAP_INVALID'
  | 'AGENT_RUNTIME_CORE_URL_INVALID'
  | 'AGENT_RUNTIME_REQUEST_ABORTED'
  | 'AGENT_RUNTIME_UNAVAILABLE'

export function isAgentWorkerBootstrapErrorCode(value: unknown): value is AgentWorkerBootstrapErrorCode {
  // 仅传递本地定义的诊断码，禁止把 HTTP 错误正文或任意异常内容写入宿主日志。
  return value === 'AGENT_RUNTIME_BOOTSTRAP_FAILED'
    || value === 'AGENT_RUNTIME_BOOTSTRAP_INVALID'
    || value === 'AGENT_RUNTIME_CORE_URL_INVALID'
    || value === 'AGENT_RUNTIME_REQUEST_ABORTED'
    || value === 'AGENT_RUNTIME_UNAVAILABLE'
}

export interface AgentWorkerSteerAckMessage {
  type: 'steer_ack'
  protocol_version: typeof agentRuntimeProtocolVersion
  run_id: string
  generation: number
  client_request_id: string
  accepted: boolean
  error_code?: string
}

export type AgentWorkerOutboundMessage =
  | { type: 'image_budget'; protocol_version: typeof agentRuntimeProtocolVersion; run_id: string; generation: number; request_id: string; bytes: number; action: 'acquire' | 'release' }
  | AgentWorkerStartedMessage
  | AgentWorkerSettledMessage
  | AgentWorkerFatalMessage
  | AgentWorkerSteerAckMessage

export function isAgentWorkerOutboundMessage(value: unknown): value is AgentWorkerOutboundMessage {
  if (!isRecord(value)
    || value.protocol_version !== agentRuntimeProtocolVersion
    || !validRunID(value.run_id)
    || !validGeneration(value.generation)) {
    return false
  }
  if (value.type === 'started') {
    return true
  }
  if (value.type === 'image_budget') {
    return validClientRequestID(value.request_id) && Number.isSafeInteger(value.bytes) && Number(value.bytes) > 0
      && (value.action === 'acquire' || value.action === 'release')
  }
  if (value.type === 'settled') {
    return value.outcome === 'completed'
      || value.outcome === 'cancelled'
      || value.outcome === 'failed'
  }
  if (value.type === 'steer_ack') {
    return validClientRequestID(value.client_request_id)
      && typeof value.accepted === 'boolean'
      && (value.accepted
        ? value.error_code === undefined
        : validErrorCode(value.error_code))
  }
  return value.type === 'fatal'
    && (value.category === 'bootstrap_failed' || value.category === 'runtime_failed')
    && (value.error_code === undefined
      || value.category === 'bootstrap_failed' && isAgentWorkerBootstrapErrorCode(value.error_code))
}

export function validAgentWorkerStartMessage(value: unknown): value is AgentWorkerStartMessage {
  return isRecord(value)
    && value.type === 'start'
    && (value.integrations_version === undefined || value.integrations_version === 3)
    && value.protocol_version === agentRuntimeProtocolVersion
    && validRunID(value.run_id)
    && validGeneration(value.generation)
    && typeof value.core_base_url === 'string'
    && typeof value.ticket === 'string'
    && value.ticket.length >= 40
    && value.ticket.length <= 128
    && isAgentSkillBundleSnapshot(value.skills)
}

function validErrorCode(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 128
    && /^[A-Z][A-Z0-9_]+$/.test(value)
}
