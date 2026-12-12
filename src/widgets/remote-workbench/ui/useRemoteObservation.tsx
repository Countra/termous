import { useCallback, useEffect, useState } from 'react'
import type { AppTheme } from '#common/contracts'
import type { RemoteClient, Session, Inventory } from '#entities/remote-control'
import type { ObservationTools, RemoteCopy } from '#features/remote-control'
import { observationCapability } from '../model/observation'
import { ObservedSession } from './RemoteObservation'

// 终端切换或被其他工具覆盖时，保留已启用的监控实例，只切换展示位置。
export function useRemoteObservation(client: RemoteClient | undefined, tabs: Session[], inventory: Inventory | undefined,
  ready: boolean, theme: AppTheme, copy: RemoteCopy, capabilities = client?.connection.capabilities) {
  const [tools, setTools] = useState<Record<string, ObservationTools>>({})
  const [visible, setVisible] = useState(() => !document.hidden)
  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const publish = useCallback((id: string, next?: ObservationTools) => setTools(previous => {
    const result = { ...previous }
    if (next) result[id] = next
    else delete result[id]
    return result
  }), [])
  const supported = capabilities?.includes(observationCapability)
  const observers = client && supported && inventory && tabs.map(tab => {
    if (tab.kind !== 'ssh') return null
    const live = inventory.sessions.find(s => s.id === tab.id && s.kind === 'ssh' && s.state === 'connected')
    if (!live || live.hostId !== tab.hostId || live.profileId !== tab.profileId || live.generation !== tab.generation) return null
    const key = [client.connection.id, client.connection.scope.generation, inventory.revision, live.id, live.hostId, live.profileId, live.generation]
    return <ObservedSession key={key.join(':')}
      client={client} id={tab.id} enabled={ready && visible} theme={theme} copy={copy} publish={publish} />
  })
  return { tools: ready && supported ? tools : undefined, observers }
}
