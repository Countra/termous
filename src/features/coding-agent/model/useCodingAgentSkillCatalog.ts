import { useEffect, useMemo, useState } from 'react'
import type { CodingAgentCatalogEntry, CodingAgentScope } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'

const emptySkills: CodingAgentCatalogEntry[] = []

export function useCodingAgentSkillCatalog(api: CodingAgentGateway, { source_id, generation }: CodingAgentScope, directory: string, requested: boolean, sessionId?: string) {
  const [revision, setRevision] = useState(0)
  const request = useMemo(() => requested && directory ? { api, scope: { source_id, generation }, directory, revision, sessionId } : undefined,
    [api, directory, generation, requested, revision, source_id, sessionId])
  const [result, setResult] = useState<{ request: NonNullable<typeof request>; entries: CodingAgentCatalogEntry[]; failed?: boolean }>()
  const current = request && result?.request === request ? result : undefined

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    void request.api.catalog(request.scope, 'skills', request.directory, controller.signal, request.sessionId).then(entries => {
      if (!controller.signal.aborted) setResult({ request, entries })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ request, entries: emptySkills, failed: true })
    })
    return () => controller.abort()
  }, [request])

  return {
    skills: current?.entries ?? emptySkills,
    loading: !!request && !current,
    failed: !!current?.failed,
    retry: () => setRevision(value => value + 1),
  }
}
