import { useEffect, useState } from 'react'
import type { NoteSearchLocation } from '#common/contracts'
import type { Note, NoteSearchIntent } from '#entities/note'

type Resolution = {
  request: NoteSearchIntent
  body: string
  location: NoteSearchLocation | null
}

export function useNoteSearchLocation(note: Note | undefined, request: NoteSearchIntent | undefined) {
  const [result, setResult] = useState<Resolution>()
  const noteId = note?.id
  const body = note?.body
  useEffect(() => {
    if (!request || body === undefined || request.noteId !== noteId) return
    const abort = new AbortController()
    async function verify(current: string, target: NoteSearchIntent) {
      const publish = (location: NoteSearchLocation | null) => {
        if (!abort.signal.aborted) setResult({request: target, body: current, location})
      }
      try {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(current))
        if (abort.signal.aborted) return
        const digest = [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, '0')).join('')
        if (digest === target.location.body_digest && validBlock(target.location, current.length)) {
          publish(target.location)
          return
        }
        const relocated = await target.relocate(abort.signal)
        publish(relocated?.body_digest === digest && validBlock(relocated, current.length) ? relocated : null)
      } catch {
        publish(null)
      }
    }
    void verify(body, request)
    return () => abort.abort()
  }, [noteId, body, request])

  return result && result.request === request && result.request.noteId === noteId && result.body === body
    ? result.location
    : undefined
}

function validBlock(location: NoteSearchLocation, length: number) {
  const {start, end} = location.block
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= length
}
