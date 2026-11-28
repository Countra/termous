import type { CodingAgentDocument } from './types.ts'

export async function decodeCodingAgentPlanReview(value: unknown): Promise<CodingAgentDocument | null> {
  if (!value || typeof value !== 'object' || !('plan' in value)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  if (value.plan === null) return null
  const plan = value.plan as Partial<CodingAgentDocument> | undefined
  if (!plan || plan.kind !== 'plan' || typeof plan.text !== 'string' || !plan.text.trim()
    || typeof plan.digest !== 'string' || !/^[a-f0-9]{64}$/.test(plan.digest)
    || ![plan.session_id, plan.turn_id, plan.item_id].every(id => typeof id === 'string' && id.length > 0 && id.length <= 256)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plan.text))
  const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
  if (digest !== plan.digest) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  return plan as CodingAgentDocument
}
