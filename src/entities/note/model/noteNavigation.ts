import { createContext } from 'react'
import type { NoteEditState, NoteReference } from './types'

export interface NoteEditorRequest extends NoteEditState {
  saveAsCopy?: boolean
  // 返回 false 表示来源草稿已失效，接收方应保留当前编辑。
  settle?: (accepted: boolean) => boolean
}

export interface NoteLibraryIntent {
  target: NoteReference
  editor?: NoteEditorRequest
}

export const NoteNavigation = createContext<((target: NoteReference, editor?: NoteEditorRequest) => void) | null>(null)
export const NoteForwardNavigation = createContext<((profileId: string) => void) | null>(null)
