import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { type CodingAgentCommand, decodeCodingAgentSnapshot } from '#common/coding-agent'
import { asRecord, sharedProjects } from '#common/coding-workbench'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { TermousApiError } from '#shared/api'

export type Request = Parameters<RemoteClient['coding']>[0]
export type ManagementCall = (action: Action, request?: Omit<Request, 'action'>, signal?: AbortSignal) => Promise<unknown>

export function managementCall(client: RemoteClient, grantId: string, engineId: string): ManagementCall {
  return async (action, { management, ...request } = {}, signal) => {
    try {
      return await client.coding({ grantId, ...request, action, management: { engineId, ...management } }, signal)
    } catch (error) {
      if (error instanceof RemoteError && !error.uncertain && error.code === 'coding_request_too_large') {
        throw new TermousApiError(error.message, error.code, 413)
      }
      if (error instanceof RemoteError && error.code === 'coding_session_in_use') throw new TermousApiError(error.message, 'CODING_AGENT_SESSION_IN_USE', 409)
      if (error instanceof RemoteError && !error.uncertain && (error.code.startsWith('coding_delete_') || error.code === 'coding_busy' ||
        /denied|forbidden|stale|invalid|unsupported|not_found|conflict|changed/.test(error.code))) {
        throw new TermousApiError(error.message, error.code, 409)
      }
      throw error
    }
  }
}

export function managementSnapshot(value: unknown) {
  const row = asRecord(value)
  if (typeof row.full_control !== 'boolean') throw new Error('coding_snapshot_invalid')
  const prefs = row.preferences === undefined ? {} : asRecord(row.preferences)
  for (const key of ['show_reasoning_summaries', 'full_access']) {
    if (prefs[key] !== undefined && typeof prefs[key] !== 'boolean') throw new Error('coding_snapshot_invalid')
  }
  const preferences = { reasoning: prefs.show_reasoning_summaries === true, fullAccess: prefs.full_access as boolean | undefined }
  return { preferences, snapshot: decodeCodingAgentSnapshot(row.snapshot), full: row.full_control, grants: sharedProjects(row.grants ?? []) }
}

export function commandRequest(sessionId: string, body: CodingAgentCommand): Omit<Request, 'action'> {
  return {
    sessionId, generation: body.generation, operationId: body.operation_id, turnId: body.review?.turn_id ?? body.turn_id,
    itemId: body.review?.item_id ?? body.queue_id, digest: body.review?.digest, text: body.input?.text,
    attachmentIds: body.input?.resource_ids, expectedSettingsDigest: body.expected_settings_digest,
    management: {
      sourceId: body.source_id, directory: body.directory, title: body.title, confirmed: body.confirmed,
      skillIds: body.input?.skill_ids, files: body.input?.file_refs?.map(({ kind, path }) => ({ kind, path })),
      options: body.options, queueIds: body.queue_ids,
      goal: body.goal && { objective: body.goal.objective, status: body.goal.status,
        tokenBudget: body.goal.token_budget === undefined ? undefined : BigInt(body.goal.token_budget) }
    }
  }
}
