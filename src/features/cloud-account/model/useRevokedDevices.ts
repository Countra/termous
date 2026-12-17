import { useCallback, useEffect, useRef, useState } from 'react'
import type { CloudDeviceManagementPage } from '#common/contracts'
import type { CloudGateway } from '#entities/cloud'
import { useCloudChanges } from './useCloudChanges'
import { useCloudReconnect } from './useCloudReconnect'

export function useRevokedDevices(api: CloudGateway, generation: string, enabled: boolean, refreshRevision: number) {
  const [cursors, setCursors] = useState([''])
  const [page, setPage] = useState<CloudDeviceManagementPage>()
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const request = useRef<AbortController | null>(null)
  const after = cursors[cursors.length - 1]

  const load = useCallback(async () => {
    if (!enabled || api.getStatus()?.generation !== generation) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const current = () => !controller.signal.aborted && api.getStatus()?.generation === generation
    setLoading(true)
    try {
      const value = await api.managedDevices(generation, 'revoked', after, controller.signal)
      if (current()) {
        setPage(value)
        setError(false)
      }
    } catch {
      if (current()) setError(true)
    } finally {
      if (current()) setLoading(false)
    }
  }, [api, generation, enabled, after])

  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load, refreshRevision])
  useCloudChanges(api, generation, ['devices'], load)
  useCloudReconnect(api, generation, load)

  const hasPrevious = cursors.length > 1
  const next = page?.has_more && page.next !== after ? page.next : ''
  const move = (direction: 'previous' | 'next') => {
    const canMove = direction === 'previous' ? hasPrevious : !loading && Boolean(next)
    if (!enabled || !canMove) return
    // 翻页时取消旧游标的请求，避免把上一页结果渲染到新页。
    request.current?.abort()
    setPage(undefined)
    setError(false)
    setLoading(true)
    setCursors(direction === 'previous' ? cursors.slice(0, -1) : [...cursors, next])
  }
  return { page, loading, error, load, hasPrevious, hasNext: Boolean(next), move }
}
