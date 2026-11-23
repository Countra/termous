import { TermousApiTransport } from '#shared/api'
import { announceNoteChange } from '#entities/note'
import type { Note, NoteDraft, NoteFilter, NoteGateway, NoteGroup, NotePlacement, NoteSummary, NoteForwardPreview, NoteForwardReceipt, NoteForwardSource } from '#entities/note'

const notes = '/api/v1/notes'
const groups = '/api/v1/note-groups'

function changed<T>(value: T) {
  announceNoteChange()
  return value
}

export class NotesClient extends TermousApiTransport implements NoteGateway {
  list(filter: NoteFilter, signal?: AbortSignal) {
    const query = new URLSearchParams({ limit: '50' })
    for (const [key, value] of Object.entries(filter)) {
      if (value !== undefined && value !== '') query.set(key, String(value))
    }
    return this.request<{items: NoteSummary[]; next_offset?: number}>(`${notes}?${query}`, { signal })
  }

  get(id: string, signal?: AbortSignal) {
    return this.request<Note>(`${notes}/${encodeURIComponent(id)}`, { signal })
  }

  save(draft: NoteDraft, existing?: {id: string; revision: number}) {
    const references = draft.references.map(({kind, id}) => ({kind, id}))
    return this.request<Note>(existing ? `${notes}/${encodeURIComponent(existing.id)}` : notes, {
      method: existing ? 'PUT' : 'POST', body: { ...draft, references, expected_revision: existing?.revision },
    }).then(changed)
  }

  place(id: string, placement: NotePlacement) {
    return this.request<void>(`${notes}/${encodeURIComponent(id)}/position`, { method: 'PATCH', body: placement }).then(changed)
  }

  remove(id: string, revision: number) {
    return this.request<void>(`${notes}/${encodeURIComponent(id)}?revision=${revision}`, { method: 'DELETE' }).then(changed)
  }

  groups(signal?: AbortSignal) {
    return this.request<NoteGroup[]>(groups, { signal })
  }

  saveGroup(name: string, existing?: NoteGroup) {
    return this.request<NoteGroup>(existing ? `${groups}/${encodeURIComponent(existing.id)}` : groups, {
      method: existing ? 'PUT' : 'POST', body: { name, expected_revision: existing?.revision },
    }).then(changed)
  }

  removeGroup(group: NoteGroup) {
    return this.request<void>(`${groups}/${encodeURIComponent(group.id)}?revision=${group.revision}`, { method: 'DELETE' }).then(changed)
  }

  previewForward({note_id, ...body}: NoteForwardSource) {
    return this.request<NoteForwardPreview>(notes + '/' + encodeURIComponent(note_id) + '/forwarding/preview', {method: 'POST', body})
  }

  startForward({note_id, ...source}: NoteForwardSource, preview_version: string, operation_id: string) {
    return this.request<NoteForwardReceipt>(notes + '/' + encodeURIComponent(note_id) + '/forwarding/start',
      {method: 'POST', body: {...source, preview_version, operation_id}})
  }

  forwardReceipt(operation: string) {
    return this.request<NoteForwardReceipt>('/api/v1/note-forwarding/receipts/' + encodeURIComponent(operation))
  }
}
