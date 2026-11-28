export interface SearchRange {
  start: number
  end: number
}

export type SearchKind = 'note'

export interface SearchTarget {
  type: SearchKind
  id: string
}

export interface NoteSearchAnchor {
  block_digest: string
  occurrence: number
}

export interface NoteSearchLocation extends NoteSearchAnchor {
  revision: number
  body_digest: string
  block: SearchRange
  visible: SearchRange
  text: string
}

export interface SearchMatch {
  snippet: string
  highlight: SearchRange
  heading?: string
  note?: NoteSearchLocation
}

export interface SearchItem {
  target: SearchTarget
  title: string
  group?: string
  match_count: number
  matches: SearchMatch[]
}

export interface SearchRequest {
  q: string
  types?: readonly SearchKind[]
  within?: SearchTarget
  resolve?: NoteSearchAnchor
  cursor?: string
}

export interface SearchPage {
  state: 'ready' | 'indexing' | 'unavailable' | 'stale'
  items: SearchItem[]
  next_cursor?: string
}

export interface SearchGateway {
  search: (input: SearchRequest, signal?: AbortSignal) => Promise<SearchPage>
}
