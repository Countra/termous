import type { ForwardProfile } from '#entities/forward'

export const noteResourceKinds = ['host', 'ssh_profile', 'file_profile', 'desktop_profile', 'forward_profile'] as const
export type NoteResourceKind = (typeof noteResourceKinds)[number]

export interface NoteReference {
  kind: NoteResourceKind
  id: string
}

export interface NoteResource extends NoteReference {
  label: string
  hostId?: string
  forwardRoute?: Pick<ForwardProfile, 'id' | 'host_id' | 'mode' | 'bind_host' | 'bind_port' | 'target_host' | 'target_port'> & {ssh_profile_id: string}
}

export interface NoteGroup {
  id: string
  name: string
  revision: number
}

export const ungroupedNoteScope = '~ungrouped'

export interface NoteSummary {
  id: string
  title: string
  group_id: string
  tags: string[]
  references: NoteReference[]
  revision: number
  updated_at: string
}

export interface Note extends NoteSummary {
  body: string
}

export type NoteDraft = Pick<Note, 'title' | 'group_id' | 'tags' | 'references' | 'body'>

export interface NoteEditState {
  original?: Pick<Note, 'id' | 'revision'>
  draft: NoteDraft
  dirty: boolean
}

export interface NoteFilter {
  q?: string
  group_id?: string
  tag?: string
  kind?: NoteResourceKind
  resource_id?: string
  host_id?: string
  offset?: number
  limit?: number
  sort?: 'manual'
}

export interface NotePlacement {
  group_id: string
  anchor_id: string
  after: boolean
  expected_revision: number
  sort?: NoteFilter['sort']
}

export interface NoteGateway {
  list(filter: NoteFilter, signal?: AbortSignal): Promise<{items: NoteSummary[]; next_offset?: number}>
  get(id: string, signal?: AbortSignal): Promise<Note>
  save(draft: NoteDraft, existing?: {id: string; revision: number}): Promise<Note>
  place(id: string, placement: NotePlacement): Promise<void>
  remove(id: string, revision: number): Promise<void>
  groups(signal?: AbortSignal): Promise<NoteGroup[]>
  saveGroup(name: string, existing?: NoteGroup): Promise<NoteGroup>
  removeGroup(group: NoteGroup): Promise<void>
}
