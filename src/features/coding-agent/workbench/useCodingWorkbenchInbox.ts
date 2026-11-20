import { useCallback, useEffect, useMemo } from 'react'
import type { InboxGateway, InboxTaskDraft } from '#common/coding-workbench'
import type { CloudGateway } from '#entities/cloud'
import { useWorkbenchRead } from './useWorkbenchRead'
import { inboxGrantKey } from './inboxCatalog'

export function useCodingWorkbenchInbox(gateway: InboxGateway, cloud: CloudGateway, generation?: string) {
  const load = useCallback((signal: AbortSignal) => gateway.inbox(generation!, signal), [gateway, generation])
  const { value, error, refresh } = useWorkbenchRead(load, 60000, !!generation)
  const drafts = useMemo(() => generation ? new Map<string, InboxTaskDraft>() : undefined, [generation])
  useEffect(() => {
    if (!value || !drafts) return
    const grants = new Set(value.projects.filter(p => p.execute).map(p => inboxGrantKey(p.host, p.grant_id)))
    for (const grant of drafts.keys()) if (!grants.has(grant)) drafts.delete(grant)
  }, [value, drafts])
  useEffect(() => {
    if (!generation) return
    return cloud.subscribeChanges(change => {
      if (change.generation === generation && change.changes.some(area => area === 'coding_workbench' || area === 'devices')) refresh()
    })
  }, [cloud, generation, refresh])
  return { value, error, refresh, drafts }
}
