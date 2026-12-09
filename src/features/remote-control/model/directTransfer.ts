import { createContext, useSyncExternalStore } from 'react'
import type { RemoteTransferActivity } from '#common/contracts'

export const DirectTransferContext = createContext<{
  open(): void
  expanded: boolean
  activity?: RemoteTransferActivity
} | undefined>(undefined)

const directoriesCollapsedKey = 'termous.remote-file-transfer.directories-collapsed.v1'
const directoryPreferenceChanges = new EventTarget()
let unsavedDirectoriesCollapsed: boolean | undefined

function readDirectoriesCollapsed() {
  if (unsavedDirectoriesCollapsed !== undefined) return unsavedDirectoriesCollapsed
  try {
    return window.localStorage.getItem(directoriesCollapsedKey) === 'true'
  } catch {
    return false
  }
}

function subscribeToDirectoryPreference(update: () => void) {
  function syncFromStorage(event: StorageEvent) {
    if (event.key !== directoriesCollapsedKey && event.key !== null) return
    unsavedDirectoriesCollapsed = undefined
    update()
  }
  window.addEventListener('storage', syncFromStorage)
  directoryPreferenceChanges.addEventListener('change', update)
  return () => {
    window.removeEventListener('storage', syncFromStorage)
    directoryPreferenceChanges.removeEventListener('change', update)
  }
}

function saveDirectoriesCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(directoriesCollapsedKey, String(collapsed))
    unsavedDirectoriesCollapsed = undefined
  } catch {
    unsavedDirectoriesCollapsed = collapsed
  }
  directoryPreferenceChanges.dispatchEvent(new Event('change'))
}

export function useFileDeliveryDirectoriesCollapsed() {
  const collapsed = useSyncExternalStore(subscribeToDirectoryPreference, readDirectoriesCollapsed, () => false)
  return [collapsed, saveDirectoriesCollapsed] as const
}
