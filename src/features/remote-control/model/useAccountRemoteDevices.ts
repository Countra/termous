import { useEffect, useRef, useState } from 'react'
import type { RemoteDevice, RemoteLauncher } from '#common/contracts'
import { unwrap } from '#entities/remote-control'

interface Directory {
  devices: RemoteDevice[]
  error?: unknown
}

// 设备页保留已登记列表，在线能力只在当前账号和可见的设备页内有效。
export function useAccountRemoteDevices(api: RemoteLauncher | undefined, generation: string) {
  const [directory, setDirectory] = useState<Directory>()
  const [connectionError, setConnectionError] = useState<unknown>()
  const refresh = useRef<() => void>(undefined)

  useEffect(() => {
    setDirectory(undefined)
    setConnectionError(undefined)
    if (!api) return
    let request = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      clearTimeout(timer)
      const current = ++request
      if (document.hidden) {
        setDirectory(undefined)
        return
      }
      try {
        const devices = unwrap(await api.devices(generation))
        if (current === request) setDirectory({ devices })
      } catch (error) {
        if (current === request) setDirectory({ devices: [], error })
      }
      if (current === request) timer = setTimeout(read, 15_000)
    }
    refresh.current = read
    document.addEventListener('visibilitychange', read)
    void read()
    return () => {
      ++request
      refresh.current = undefined
      document.removeEventListener('visibilitychange', read)
      clearTimeout(timer)
    }
  }, [api, generation])

  const connect = async (device: Pick<RemoteDevice, 'id' | 'name'>) => {
    const reload = refresh.current
    if (!api || !reload) return
    setConnectionError(undefined)
    try {
      unwrap(await api.open(generation, device.id, device.name))
    } catch (reason) {
      if (reload !== refresh.current) return
      setConnectionError(reason)
      reload()
    }
  }
  return { directory, reload: () => refresh.current?.(), connect, connectionError, clearError: () => setConnectionError(undefined) }
}
