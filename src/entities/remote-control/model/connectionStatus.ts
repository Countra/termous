import { useSyncExternalStore } from 'react'
import { getTermousBridge } from '#shared/bridge'
import type { RemoteConnectionStatusState, RemoteDeviceIdentity } from '#common/contracts'

const initialState: RemoteConnectionStatusState = { snapshot: null, stale: true }
let state = initialState
let release: (() => void) | undefined
const listeners = new Set<() => void>()

function subscribe(notify: () => void) {
  listeners.add(notify)
  if (listeners.size === 1) {
    release = getTermousBridge()?.remoteControl?.connectionStatus?.(value => {
      state = value
      for (const listener of listeners) listener()
    })
  }
  return () => {
    listeners.delete(notify)
    if (listeners.size === 0) {
      release?.()
      release = undefined
      state = initialState
    }
  }
}

const noSubscription = () => () => undefined
const snapshot = () => state
const serverSnapshot = () => initialState

export function useRemoteConnectionStatus(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : noSubscription, snapshot, serverSnapshot)
}

export function useRemoteViewerDevice(deviceId: string | undefined): RemoteDeviceIdentity | undefined {
  const value = useRemoteConnectionStatus(!!deviceId)
  if (!deviceId) return
  return (!value.stale && value.snapshot?.connections.find(row => row.direction === 'inbound' && row.device.id === deviceId)?.device) || { id: deviceId }
}
