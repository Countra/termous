import { useEffect, useState } from 'react'
import type { DeviceShareConnectionStatus, DeviceSharingBridge } from '#common/contracts'
import { shareResult } from './useDeviceShares'

export function useShareConnectionStatus(bridge?: DeviceSharingBridge, generation?: string) {
  const [sample, setSample] = useState<{ generation: string; value?: DeviceShareConnectionStatus }>()

  useEffect(() => {
    if (!generation || typeof bridge?.status !== 'function') return
    const account = generation
    const client = bridge
    let stopped = false
    let pending = false
    let revision = 0
    let timer: number | undefined

    async function read() {
      if (stopped || pending || document.hidden) return
      pending = true
      const started = revision
      const result = await shareResult(() => client.status(account))
      pending = false
      if (stopped || document.hidden) return
      if (started !== revision) {
        void read()
        return
      }
      const value = result.ok ? result.value : undefined
      setSample({ generation: account, value })
      timer = window.setTimeout(() => void read(), value?.connections.length ? 1_000 : 3_000)
    }

    function visibilityChanged() {
      revision++
      window.clearTimeout(timer)
      if (document.hidden) setSample(undefined)
      else void read()
    }

    document.addEventListener('visibilitychange', visibilityChanged)
    void read()
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.clearTimeout(timer)
    }
  }, [bridge, generation])

  return typeof bridge?.status === 'function' && sample?.generation === generation ? sample?.value : undefined
}
