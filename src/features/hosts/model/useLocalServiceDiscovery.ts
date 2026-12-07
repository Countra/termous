import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { HostAccessCatalog } from '#entities/host-asset'
import { unconfiguredLocalServices, type LocalConnectionsGateway, type LocalServiceCandidate } from './localConnections'

const observationLifetimeMs = 30_000

interface Observation {
  candidates: LocalServiceCandidate[]
  receivedAt: number
}

export function useLocalServiceDiscovery(
  gateway: LocalConnectionsGateway,
  catalog: HostAccessCatalog | null | undefined,
) {
  const [observation, setObservation] = useState<Observation>()
  const [detecting, setDetecting] = useState(false)
  const [failed, setFailed] = useState(false)
  const [explicit, setExplicit] = useState(false)
  const [rechecking, setRechecking] = useState<ReadonlySet<string>>()
  const request = useRef<AbortController | null>(null)
  const previous = useRef<{ observation: Observation; candidates: LocalServiceCandidate[] } | null>(null)
  const detect = useCallback(async (manual = false) => {
    if (manual) setExplicit(true)
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setFailed(false)
    setDetecting(true)
    try {
      const candidates = await gateway.discoverLocalServices(controller.signal)
      if (request.current === controller) setObservation({ candidates, receivedAt: Date.now() })
    } catch {
      if (request.current === controller) setFailed(true)
    } finally {
      if (request.current === controller) {
        request.current = null
        setDetecting(false)
        setRechecking(undefined)
      }
    }
  }, [gateway])

  useEffect(() => {
    setObservation(undefined)
    setExplicit(false)
    setRechecking(undefined)
    void detect()
    return () => {
      request.current?.abort()
      request.current = null
      previous.current = null
    }
  }, [detect])

  const candidates = useMemo(() => (
    observation && catalog !== undefined ? unconfiguredLocalServices(observation.candidates, catalog) : []
  ), [catalog, observation])

  useLayoutEffect(() => {
    if (!observation || catalog === undefined) return
    const before = previous.current
    previous.current = { observation, candidates }
    if (before?.observation !== observation || Date.now() - observation.receivedAt < observationLifetimeMs) return
    // 已过期的建议因档案变更重新出现时，先复核端点，再显示添加入口。
    const visible = new Set(before.candidates.map(candidate => candidate.id))
    const newlyAvailable = candidates.filter(candidate => !visible.has(candidate.id))
    if (newlyAvailable.length) {
      setRechecking(new Set(newlyAvailable.map(candidate => candidate.id)))
      void detect()
    }
  }, [candidates, catalog, detect, observation])

  return {
    candidates: failed ? [] : rechecking ? candidates.filter(candidate => !rechecking.has(candidate.id)) : candidates,
    observed: observation?.candidates,
    detect,
    detecting,
    failed,
    explicit,
  }
}
