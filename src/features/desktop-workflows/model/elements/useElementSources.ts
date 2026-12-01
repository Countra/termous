import { useCallback, useEffect, useState } from 'react'
import { hostDesktopTargetKey, type HostDesktopSource } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { workflowFailure, type WorkflowFailure } from '../failure'

export function useElementSources(gateway: WorkflowElementGateway | undefined, enabled: boolean, watch = false) {
  const [sources, setSources] = useState<HostDesktopSource[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<WorkflowFailure>()
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => {
    if (!gateway || !enabled) return
    const controller = new AbortController()
    setLoading(true)
    setError(undefined)
    let reading = false
    const read = async () => {
      if (reading) return
      reading = true
      try {
        const value = await gateway.sources(controller.signal)
        if (!controller.signal.aborted) {
          setSources(value.filter(source => source.target.host.kind === 'window'))
          setError(undefined)
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setSources([])
          setError(workflowFailure(reason))
        }
      } finally {
        reading = false
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void read()
    const timer = watch ? window.setInterval(() => void read(), 5000) : undefined
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [gateway, enabled, revision, watch])
  return { sources, error, loading, reload }
}

export function elementSourceOptions(sources: HostDesktopSource[], fallback: string) {
  const counts = new Map<string, number>()
  for (const source of sources) counts.set(source.name, (counts.get(source.name) ?? 0) + 1)
  return sources.map((source, index) => ({
    value: hostDesktopTargetKey(source.target),
    label: source.name && counts.get(source.name) === 1 ? source.name : `${source.name || fallback} · ${index + 1}`,
  }))
}
