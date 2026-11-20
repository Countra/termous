import { useCallback, useState } from 'react'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { decodeCodingAgentSessions, type CodingAgentSession } from '#common/coding-agent'
import type { SharedProject } from '#common/coding-workbench'
import type { RemoteClient } from '#entities/remote-control'
import { useWorkbenchRead } from './useWorkbenchRead'

export function useProjectSessionList(client: RemoteClient, entries: SharedProject[]) {
  const [cursors, setCursors] = useState<ReadonlyMap<string, string>>()
  // 父组件按授权和代次重新挂载，轮询目录名称或权限时复用当前分页。
  const [routes] = useState(() => entries.filter(p => p.generation).map(p => ({ grant: p.grant_id, generation: p.generation })))
  const load = useCallback(async (signal: AbortSignal) => {
    const rows = new Map<string, { session: CodingAgentSession; grant: string }>()
    const next = new Map<string, string>()
    const failures = new Map<string, string>()
    const visible = routes.filter(({ grant }) => !cursors || cursors.has(grant))
    for (let index = 0; index < visible.length; index += 4) {
      signal.throwIfAborted()
      const batch = visible.slice(index, index + 4)
      const pages = await Promise.allSettled(batch.map(async ({ grant, generation }) =>
        decodeCodingAgentSessions(await client.coding({ action: Action.SESSIONS, grantId: grant, generation, cursor: cursors?.get(grant) }, signal))))
      signal.throwIfAborted()
      for (const [i, result] of pages.entries()) {
        const { grant } = batch[i]
        if (result.status === 'rejected') {
          failures.set(grant, result.reason instanceof Error ? result.reason.message : String(result.reason))
          continue
        }
        const page = result.value
        if (page.next_cursor) next.set(grant, page.next_cursor)
        for (const session of page.items) {
          const previous = rows.get(session.id)
          if (!previous || session.updated_at > previous.session.updated_at) rows.set(session.id, { session, grant })
        }
      }
    }
    const items = [...rows.values()].sort((a, b) => b.session.updated_at - a.session.updated_at || a.session.id.localeCompare(b.session.id))
    return { items, next, failures }
  }, [client, cursors, routes])
  const read = useWorkbenchRead(load, 10000)
  return { ...read, older: !!read.value?.next.size, paged: !!cursors,
    first: () => setCursors(undefined), more: () => { if (read.value?.next.size) setCursors(read.value.next) } }
}
