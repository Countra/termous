import { renderHook, waitFor } from '@testing-library/react'
import { webcrypto, createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import type { Note, NoteSearchIntent } from '#entities/note'
import { useNoteSearchLocation } from './useNoteSearchLocation'

afterEach(() => vi.unstubAllGlobals())

it('仅元数据刷新时保留命中，正文改变后重新定位', async () => {
  const verify = vi.fn(webcrypto.subtle.digest.bind(webcrypto.subtle))
  vi.stubGlobal('crypto', { subtle: { digest: verify } })
  const note: Note = { id: 'n1', title: '端口说明', body: '端口', revision: 3, group_id: '', tags: [], references: [], updated_at: '' }
  const location = {
    revision: note.revision, body_digest: createHash('sha256').update(note.body).digest('hex'),
    block: { start: 0, end: 2 }, block_digest: '', visible: { start: 0, end: 2 }, text: '端口', occurrence: 0,
  }
  const request: NoteSearchIntent = { noteId: note.id, location, relocate: vi.fn(async () => undefined), settle: vi.fn() }
  const { result, rerender } = renderHook(current => useNoteSearchLocation(current, request), { initialProps: note })
  await waitFor(() => expect(result.current).toBe(location))

  rerender({ ...note, title: '标题更新', revision: 4 })
  expect(result.current).toBe(location)
  expect(verify).toHaveBeenCalledTimes(1)

  rerender({ ...note, body: '正文改动', revision: 5 })
  await waitFor(() => expect(result.current).toBeNull())
  expect(request.relocate).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal))
})
