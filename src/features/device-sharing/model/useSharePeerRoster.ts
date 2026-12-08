import { useEffect, useState } from 'react'
import type { DeviceSharePeer, DeviceSharingBridge } from '#common/contracts'
import { shareResult } from './useDeviceShares'

export function useSharePeerRoster(bridge: DeviceSharingBridge, generation: string, fallback: DeviceSharePeer[]) {
  const [roster, setRoster] = useState<DeviceSharePeer[]>()

  useEffect(() => {
    if (typeof bridge.watchPeers !== 'function') return
    const watchID = crypto.randomUUID()
    let watching = true
    let after: string | undefined
    let retry: number | undefined
    async function read() {
      const result = await shareResult(() => bridge.watchPeers(generation, watchID, after))
      if (!watching) return
      if (result.ok && result.value.cursor) {
        const unchanged = after === result.value.cursor
        after = result.value.cursor
        setRoster(result.value.peers)
        if (!unchanged) {
          void read()
          return
        }
      }
      retry = window.setTimeout(() => void read(), result.ok && result.value.cursor ? 250 : 4_000)
    }
    void read()
    return () => {
      watching = false
      window.clearTimeout(retry)
      void shareResult(() => bridge.stopPeerWatch(generation, watchID))
    }
  }, [bridge, generation])
  return roster ?? fallback
}
