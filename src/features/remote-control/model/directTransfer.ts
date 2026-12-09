import { createContext } from 'react'
import type { RemoteTransferActivity } from '#common/contracts'

export const DirectTransferContext = createContext<{
  open(): void
  expanded: boolean
  activity?: RemoteTransferActivity
} | undefined>(undefined)
