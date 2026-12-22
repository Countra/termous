import { useEffect, useState } from 'react'
import type { HostDesktopSource } from '#common/contracts'
import type { WorkflowGateway } from '#entities/desktop-workflow'
import type { SourceLoadStatus } from './workspace/types'
import { sourceRefreshDelay } from './workflowSources'

export function useWorkflowHostSources(gateway: WorkflowGateway, active: boolean) {
  const [sources, setSources] = useState<HostDesktopSource[]>([])
  const [status, setStatus] = useState<SourceLoadStatus>('loading')
  useEffect(() => {
    setSources([])
    if (!active || !gateway.hostSources) { setStatus('ready'); return }
    setStatus('loading')
    const controller = new AbortController()
    let reading = false
    let indicator: ReturnType<typeof setTimeout> | undefined
    const refresh = async () => {
      if (reading || controller.signal.aborted) return
      reading = true
      indicator = setTimeout(() => setStatus('loading'), sourceRefreshDelay)
      try {
        const next = await gateway.hostSources!(controller.signal)
        if (controller.signal.aborted) return
        setSources(next)
        setStatus('ready')
      } catch {
        if (controller.signal.aborted) return
        // 失败可能表示观察权限已撤销，不能继续提供上次的窗口列表。
        setSources([])
        setStatus('failed')
      } finally {
        clearTimeout(indicator)
        reading = false
      }
    }
    void refresh()
    const timer = setInterval(() => void refresh(), 5000)
    return () => { controller.abort(); clearInterval(timer); clearTimeout(indicator) }
  }, [gateway, active])
  return { sources, status }
}
