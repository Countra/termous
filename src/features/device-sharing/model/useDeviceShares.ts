import { useCallback, useEffect, useRef, useState } from 'react'
import type { DeviceShareItem, DeviceShareView, DeviceSharingBridge, RemoteResult } from '#common/contracts'
import { shareTaskActive } from './presentation'
import { useReceivedShares } from './useReceivedShares'

const initialState: { view?: DeviceShareView; error?: string; refreshing: boolean } = { refreshing: true }

export async function shareResult<T>(request: () => Promise<RemoteResult<T>>, options?: { uncertainOnDisconnect: boolean }): Promise<RemoteResult<T>> {
  try {
    return await request()
  } catch {
    return { ok: false, code: 'remote_request_failed', uncertain: options?.uncertainOnDisconnect }
  }
}

type ShareReader = Pick<DeviceSharingBridge, 'view' | 'refresh' | 'watchCatalog' | 'stopCatalogWatch'>

export function useDeviceShares(bridge: ShareReader, generation: string) {
  const [state, setState] = useState(initialState)
  const [directoryRefresh, setDirectoryRefresh] = useState<{ refreshing: boolean; error?: string }>({ refreshing: false })
  const owner = useRef<symbol>(undefined)
  const publicationWrite = useRef(0)
  const active = useRef<{ directory: boolean; done: Promise<void> }>(undefined)
  const manual = useRef<Promise<void>>(undefined)
  const live = useRef(false)
  const catalog = useReceivedShares(bridge, generation, state.view?.available === true && state.view.catalog_watch === true)

  const refresh = useCallback(function refresh(directory = true): Promise<void> | undefined {
    const identity = owner.current
    if (!identity) return
    if (directory && live.current) {
      if (manual.current) return manual.current
      setDirectoryRefresh({ refreshing: true })
      const pending = shareResult(() => bridge.refresh(generation)).then(response => {
        if (owner.current !== identity) return
        setDirectoryRefresh({ error: response.ok ? response.value.error_code : response.code, refreshing: false })
      }).finally(() => {
        if (manual.current === pending) manual.current = undefined
      })
      manual.current = pending
      return pending
    }
    if (active.current) {
      const pending = active.current
      if (!directory || pending.directory) return pending.done
      return pending.done.then(() => owner.current === identity ? refresh() : undefined)
    }
    // 目录刷新和进度读取按顺序提交，迟到结果不覆盖新账号的视图。
    const pending = Promise.resolve().then(async () => {
      if (owner.current !== identity) return
      const observed = publicationWrite.current
      if (directory) setState(current => ({ ...current, refreshing: true }))
      const response = await shareResult(() => directory ? bridge.refresh(generation) : bridge.view(generation))
      if (owner.current !== identity) return
      if (response.ok) live.current = response.value.available && response.value.catalog_watch === true && !!bridge.watchCatalog && !!bridge.stopCatalogWatch
      if (observed !== publicationWrite.current) {
        setState(current => ({ ...current, refreshing: false }))
        return
      }
      setState(current => response.ok
        ? { view: response.value, refreshing: false }
        : { ...current, error: response.code, refreshing: false })
    }).finally(() => {
      if (active.current?.done === pending) active.current = undefined
    })
    active.current = { directory, done: pending }
    return pending
  }, [bridge, generation])

  useEffect(() => {
    const identity = Symbol()
    owner.current = identity
    live.current = false
    void refresh(false)?.then(() => {
      if (owner.current === identity && !live.current) return refresh()
    })
    const timer = window.setInterval(() => { if (!live.current) void refresh() }, 15_000)
    return () => {
      owner.current = undefined
      active.current = undefined
      manual.current = undefined
      window.clearInterval(timer)
    }
  }, [refresh])

  const transferring = state.view?.published?.some(item => item.state === 'preparing')
    || state.view?.tasks?.some(shareTaskActive)
  useEffect(() => {
    if (!transferring) return
    const timer = window.setInterval(() => void refresh(false), 1_500)
    return () => window.clearInterval(timer)
  }, [refresh, transferring])

  async function synchronize() {
    const identity = owner.current
    await active.current?.done
    if (owner.current === identity) await refresh(false)
  }

  function applyPublication(item: DeviceShareItem) {
    publicationWrite.current++
    setState(current => {
      if (!current.view?.available) return current
      const published = current.view.published.some(entry => entry.id === item.id)
        ? current.view.published.map(entry => entry.id === item.id ? item : entry)
        : [item, ...current.view.published]
      return { ...current, view: { ...current.view, published } }
    })
  }

  const view = catalog && state.view?.available ? {
    ...state.view,
    received: catalog.received,
    peers: catalog.peers.map(peer => ({ ...peer, path: state.view?.peers.find(current => current.id === peer.id)?.path })),
  } : state.view
  return {
    ...state, view, catalog, refresh, synchronize, applyPublication,
    directoryError: directoryRefresh.error, refreshing: state.refreshing || directoryRefresh.refreshing,
  }
}
