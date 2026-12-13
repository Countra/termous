import { createContext } from 'react'

export interface DirectoryMountRequest {
  sessionId: string
  generation: number
  profileId: string
  path: string
}

export const DirectoryMountContext = createContext<((request: DirectoryMountRequest) => void) | undefined>(undefined)
