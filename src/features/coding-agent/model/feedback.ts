import { decodeCodingAgentDiagnostic, type CodingAgentDiagnostic } from '#common/coding-agent'
import { TermousApiError } from '#shared/api'

export interface CodingAgentFeedback {
  operation: string
  message: string
  diagnostic?: CodingAgentDiagnostic
  code?: string
}

export function codingAgentFeedback(error: unknown, operation: string): CodingAgentFeedback {
  const diagnostic = error instanceof TermousApiError ? decodeCodingAgentDiagnostic(error.details) : undefined
  const code = error instanceof TermousApiError ? error.code : undefined
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return { operation, message, diagnostic, code }
}

export function isCodingAgentReadCanceled(error: unknown) {
  return (error instanceof TermousApiError && error.code === 'REQUEST_ABORTED') ||
    (error instanceof Error && error.name === 'AbortError')
}

export function isCodingAgentSessionMissing(error: unknown) {
  return error instanceof TermousApiError &&
    (error.code === 'CODING_AGENT_SESSION_NOT_FOUND' || error.code === 'coding_session_not_found')
}
