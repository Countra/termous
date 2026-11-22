import { createContext } from 'react'
import type { NoteReference } from './types'

export const NoteNavigation = createContext<((target: NoteReference) => void) | null>(null)
export const NoteForwardNavigation = createContext<((profileId: string) => void) | null>(null)
