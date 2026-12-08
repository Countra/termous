import { useEffect, useState } from 'react'
import type { DeviceShareCatalog, DeviceSharingBridge } from '#common/contracts'

export function useReceivedShares(bridge: Pick<DeviceSharingBridge, 'watchCatalog' | 'stopCatalogWatch'>, generation: string, enabled: boolean) {
  const [current, setCurrent] = useState<{ generation: string; catalog: DeviceShareCatalog }>()
  useEffect(() => {
    const { watchCatalog, stopCatalogWatch } = bridge
    if (!enabled || !watchCatalog || !stopCatalogWatch) return
    let active = true
    let cursor: string | undefined
    let timer: number | undefined
    const watchID = crypto.randomUUID()
    const read = watchCatalog
    async function observe() {
      let delay = 1000
      try {
        const result = await read.call(bridge, generation, watchID, cursor)
        if (!active) return
        if (result.ok && result.value.cursor) {
          delay = cursor === result.value.cursor ? 250 : 0
          cursor = result.value.cursor
          if (result.value.catalog) setCurrent({ generation, catalog: result.value.catalog })
        }
      } catch {
        // 本机连接短暂中断后，仍用原游标继续观察。
      }
      if (active) timer = window.setTimeout(() => void observe(), delay)
    }
    void observe()
    return () => {
      active = false
      if (timer !== undefined) window.clearTimeout(timer)
      void stopCatalogWatch.call(bridge, generation, watchID).catch(() => undefined)
    }
  }, [bridge, enabled, generation])
  return enabled && current?.generation === generation ? current.catalog : undefined
}
