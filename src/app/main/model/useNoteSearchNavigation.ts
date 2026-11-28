import { useRef, useState } from 'react'
import type { SearchGateway, SearchMatch, SearchTarget } from '#common/contracts'
import type { NoteSearchIntent } from '#entities/note'
import type { PageKey } from '#shared/model'

export function useNoteSearchNavigation({api, page, navigate, restorePage, clearRelated, onError}: {
  api: SearchGateway
  page: PageKey
  navigate: (page: PageKey) => Promise<boolean>
  restorePage: (page: PageKey) => void
  clearRelated: () => void
  onError: (reason: unknown) => void
}) {
  const [open, setOpen] = useState(false)
  const [intent, setIntent] = useState<NoteSearchIntent>()
  const selecting = useRef(false)

  function beginSelection() {
    if (selecting.current) return false
    selecting.current = true
    setOpen(false)
    return true
  }

  async function openMatch(target: SearchTarget, match: SearchMatch, query: string) {
    if (!selecting.current) return
    const location = match.note
    let navigated = false
    try {
      navigated = !!location && target.type === 'note' && await navigate('notes')
    } catch (reason) {
      onError(reason)
    } finally {
      if (!navigated) {
        selecting.current = false
        setOpen(true)
      }
    }
    if (!navigated || !location) return
    clearRelated()
    const pending: NoteSearchIntent = {
      noteId: target.id,
      location,
      relocate: async signal => {
        const response = await api.search({
          q: query, within: target,
          resolve: {block_digest: location.block_digest, occurrence: location.occurrence},
        }, signal)
        return response.items[0]?.matches[0]?.note
      },
      settle: result => {
        selecting.current = false
        setIntent(current => current === pending ? undefined : current)
        if (result === 'cancelled') {
          if (page !== 'notes') restorePage(page)
          setOpen(true)
        }
      },
    }
    setIntent(pending)
  }

  return {
    open, intent, beginSelection, close: () => setOpen(false),
    show: () => { if (!selecting.current) setOpen(true) },
    openMatch: (target: SearchTarget, match: SearchMatch, query: string) => void openMatch(target, match, query),
  }
}
