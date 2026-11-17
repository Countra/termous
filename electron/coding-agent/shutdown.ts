import type { AppConfig } from '#common/contracts'
import { decodeCodingAgentSnapshot } from '#common/coding-agent'

export interface CodingAgentShutdownIntent { release(): Promise<void>; renew(): Promise<void> }

export async function prepareCodingAgentShutdown(config: AppConfig, confirm: (active: number, pending: number) => Promise<boolean>): Promise<CodingAgentShutdownIntent | null> {
  const request = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(new URL(`/api/v1/coding-agent${path}`, config.apiBaseUrl), { method, headers: { 'X-Termous-Token': config.apiToken ?? '', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error('CODING_AGENT_SHUTDOWN_PREPARATION_FAILED')
    return response
  }
  const snapshot = decodeCodingAgentSnapshot(await (await request('GET', '')).json())
  const active = snapshot.sessions.filter((s) => s.status === 'inProgress' || s.status === 'active' || s.compacting || snapshot.connection.state === 'connected' && s.loaded && s.goal?.value?.status === 'active').length
  if ((active || snapshot.interactions.length) && !await confirm(active, snapshot.interactions.length)) return null
  const renew = async () => { await request('POST', '/shutdown-intent', { source_id: snapshot.connection.source_id, generation: snapshot.connection.generation }) }
  await renew()
  return { renew, release: async () => { await request('DELETE', '/shutdown-intent') } }
}
