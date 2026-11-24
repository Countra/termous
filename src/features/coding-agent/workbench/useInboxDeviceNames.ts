import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CloudGateway } from '#entities/cloud'

export type InboxDeviceDirectory = Pick<CloudGateway, 'devices' | 'subscribeChanges'>

export function useInboxDeviceNames(cloud: InboxDeviceDirectory | undefined, generation: string) {
  const { t } = useTranslation()
  const [directory, setDirectory] = useState<{ generation: string; names: Map<string, string> }>()
  useEffect(() => {
    if (!cloud) return
    const api = cloud
    let current = true, revision = 0
    async function read() {
      const request = ++revision
      try {
        const devices = await api.devices()
        if (current && revision === request) {
          setDirectory({
            generation,
            names: new Map(devices.filter(device => device.status === 'active' && device.name).map(device => [device.id, device.name])),
          })
        }
      } catch {
        // 名称查询独立于工作台读取，失败时继续用设备标识区分项目。
      }
    }
    void read()
    const stop = api.subscribeChanges(change => {
      if (change.generation === generation && change.changes.includes('devices')) void read()
    })
    return () => { current = false; stop() }
  }, [cloud, generation])

  return (host: string) => (directory?.generation === generation ? directory.names.get(host) : undefined)
    || t('codingAgent.workbench.deviceFallback', { id: host.length > 12 ? host.slice(-8) : host })
}
