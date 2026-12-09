import { ipcRenderer } from 'electron'
import type { RemoteConnectionStatusState } from '#common/contracts'

export function subscribeRemoteConnectionStatus(receive: (state: RemoteConnectionStatusState) => void) {
  let active = true, observed = false
  const listener = (_event: unknown, state: RemoteConnectionStatusState) => {
    observed = true
    if (active) receive(state)
  }
  ipcRenderer.on('remote:connection-status-changed', listener)
  void ipcRenderer.invoke('remote:connection-status').then(state => {
    if (active && !observed) receive(state)
  }).catch(() => { if (active && !observed) receive({ snapshot: null, stale: true }) })
  return () => { active = false; ipcRenderer.removeListener('remote:connection-status-changed', listener) }
}
