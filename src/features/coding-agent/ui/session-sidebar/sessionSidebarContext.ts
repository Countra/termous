import { createContext } from 'react'

export const CodingAgentSessionSidebarContext = createContext<{
  id: string
  visible: boolean
  openTab: (key: string, trigger: HTMLElement) => void
} | undefined>(undefined)
