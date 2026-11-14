import { randomUUID } from 'node:crypto'
import type { AssistantMessage } from '@earendil-works/pi-ai'
import type { AssistantResponse, AssistantResponsePart } from '../contracts/assistantResponse.ts'
import { projectPiUsage } from '../provider/runtimeUsage.ts'
import { sanitizeRuntimeProviderError } from '../provider/runtimeProviderFailure.ts'
import { assistantResponseSource } from '../provider/assistantResponseMetadata.ts'
import type { RuntimeEventSink } from '../contracts/runtimeEvents.ts'

export class AssistantResponseRecorder {
  private readonly recorded = new WeakSet<AssistantMessage>()
  private pending?: AssistantResponse
  private readonly writer: RuntimeEventSink
  private readonly assistantMessageID: string
  private readonly secrets: readonly string[]

  constructor(writer: RuntimeEventSink, assistantMessageID: string, secrets: readonly string[]) {
    this.writer = writer
    this.assistantMessageID = assistantMessageID
    this.secrets = secrets
  }

  has(message: AssistantMessage) {
    const source = assistantResponseSource(message)
    return source !== undefined && this.recorded.has(source)
  }

  capture(message: AssistantMessage, parts: AssistantResponsePart[], synthetic = false) {
    const source = assistantResponseSource(message)
    if (synthetic || !source || this.recorded.has(source)) return
    message = source
    if (this.pending || message.stopReason === 'pending') throw new Error('AGENT_RESPONSE_RECORD_INVALID')
    this.recorded.add(message)
    this.pending = {
      id: `agrsp_${randomUUID()}`, assistant_message_id: this.assistantMessageID,
      api: message.api, provider: message.provider, model: message.model,
      ...(message.responseModel === undefined ? {} : { response_model: message.responseModel }),
      ...(message.responseId === undefined ? {} : { provider_response_id: message.responseId }),
      timestamp_ms: message.timestamp,
      ...(message.durationMs === undefined ? {} : { duration_ms: Math.max(0, Math.round(message.durationMs)) }),
      usage: projectPiUsage(message.usage), stop_reason: message.stopReason === 'toolUse' ? 'tool_use' : message.stopReason,
      ...(message.rawStopReason === undefined ? {} : { raw_stop_reason: message.rawStopReason }),
      ...(message.errorMessage ? { error_message: sanitizeRuntimeProviderError(message.errorMessage, this.secrets) } : {}),
      parts,
    }
  }

  publish() {
    if (!this.pending) return
    this.writer.push('assistant_response', { assistant_response: this.pending })
    this.pending = undefined
  }
}
