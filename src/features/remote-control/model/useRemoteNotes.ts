import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NoteEntry, NoteGroupEntry } from '@termous/remote-protocol'
import { isTransientRemoteReadError, type RemoteClient } from '#entities/remote-control'
import { listNoteGroups, listNotes, readNote, type NoteFilters, type NotePage, type ReadNote } from './remoteNotes'

interface Result<T> { key: string; value?: T; error?: unknown }

export function useRemoteNotes(client: RemoteClient, { query, groupId, tag, offset }: NoteFilters & { offset: number }, noteId: string,
  onInvalidated: () => void) {
  const [catalog, setCatalog] = useState<Result<NotePage>>()
  const [document, setDocument] = useState<Result<ReadNote>>()
  const [selectionSummary, setSelectionSummary] = useState<NoteEntry>()
  const [groups, setGroups] = useState<NoteGroupEntry[]>()
  const [groupError, setGroupError] = useState<unknown>()
  const [groupsSupported, setGroupsSupported] = useState(false)
  const [revision, setRevision] = useState(0)
  const [filterRevision, setFilterRevision] = useState(0)
  const accessEpoch = useRef(0)
  const readSequence = useRef(0)
  const readsInFlight = useRef(0)
  const lastDocument = useRef<ReadNote | undefined>(undefined)
  const verifying = useRef<AbortSignal | undefined>(undefined)
  const catalogKey = JSON.stringify([query, groupId, tag, offset])
  const currentCatalog = catalog?.key === catalogKey ? catalog : undefined

  const refresh = useCallback(() => {
    setRevision(value => value + 1)
    setFilterRevision(value => value + 1)
  }, [])

  useEffect(() => {
    const stop = client.onEvent(event => {
      if (event.type !== 'notes_invalidated') return
      // 授权变化后只保留导航参数，列表、筛选选项与正文均须由宿主重新核验。
      accessEpoch.current++
      lastDocument.current = undefined
      verifying.current = undefined
      setCatalog(undefined)
      setSelectionSummary(undefined)
      setGroups(undefined)
      setGroupError(undefined)
      setDocument(undefined)
      onInvalidated()
      refresh()
    })
    const resume = () => { if (!window.document.hidden) refresh() }
    const timer = window.setInterval(() => {
      // 定时补读避开仍在等待的请求，弱网下也能等到有效结果。
      if (!window.document.hidden && readsInFlight.current === 0) setRevision(value => value + 1)
    }, 15_000)
    window.addEventListener('focus', resume)
    window.document.addEventListener('visibilitychange', resume)
    return () => {
      stop()
      window.clearInterval(timer)
      window.removeEventListener('focus', resume)
      window.document.removeEventListener('visibilitychange', resume)
    }
  }, [client, onInvalidated, refresh])

  useEffect(() => {
    const abort = new AbortController()
    const epoch = accessEpoch.current
    const isCurrent = () => !abort.signal.aborted && accessEpoch.current === epoch
    readsInFlight.current++
    void listNotes(client, { offset, query, groupId, tag }).then(value => {
      if (!isCurrent()) return
      setGroupsSupported(value.groupsSupported === true)
      setCatalog({ key: catalogKey, value })
      setSelectionSummary(previous => previous && (value.items.find(item => item.id === previous.id) ?? previous))
    }).catch(error => {
      if (!isCurrent()) return
      setCatalog(previous => ({ key: catalogKey, error,
        value: previous?.key === catalogKey && isTransientRemoteReadError(error) ? previous.value : undefined }))
    }).finally(() => {
      readsInFlight.current--
    })
    return () => abort.abort()
  }, [client, offset, query, groupId, tag, catalogKey, revision])

  useEffect(() => {
    if (!groupsSupported) return
    const abort = new AbortController()
    const epoch = accessEpoch.current
    const isCurrent = () => !abort.signal.aborted && accessEpoch.current === epoch
    void listNoteGroups(client, abort.signal).then(value => {
      if (isCurrent()) { setGroups(value); setGroupError(undefined) }
    }).catch(error => {
      if (!isCurrent()) return
      if (!isTransientRemoteReadError(error)) setGroups(undefined)
      setGroupError(error)
    })
    return () => abort.abort()
  }, [client, groupsSupported, filterRevision])

  const saveDocument = useCallback((value: ReadNote) => {
    lastDocument.current = value
    setDocument(previous => previous?.value === value && !previous.error ? previous : { key: value.id, value })
  }, [])

  const failDocument = useCallback((key: string, error: unknown) => {
    const value = isTransientRemoteReadError(error) && lastDocument.current?.id === key ? lastDocument.current : undefined
    lastDocument.current = value
    setDocument({ key, value, error })
  }, [])

  useLayoutEffect(() => () => { verifying.current = undefined }, [client, noteId])

  useEffect(() => {
    if (!noteId) {
      lastDocument.current = undefined
      setDocument(undefined)
      return
    }
    // 用户确认优先于定时补读，避免两次读取互相淘汰，导致内容未变化也被判定过期。
    if (verifying.current && !verifying.current.aborted) return
    const abort = new AbortController()
    const epoch = accessEpoch.current
    const sequence = ++readSequence.current
    const isCurrent = () => !abort.signal.aborted && accessEpoch.current === epoch && readSequence.current === sequence
    readsInFlight.current++
    void readNote(client, noteId, abort.signal, lastDocument.current).then(value => {
      if (isCurrent()) saveDocument(value)
    }).catch(error => {
      if (isCurrent()) failDocument(noteId, error)
    }).finally(() => {
      readsInFlight.current--
    })
    return () => abort.abort()
  }, [client, noteId, revision, saveDocument, failDocument])

  async function verify(note: ReadNote, signal: AbortSignal) {
    const epoch = accessEpoch.current
    readSequence.current++
    verifying.current = signal
    const isCurrent = () => !signal.aborted && accessEpoch.current === epoch && verifying.current === signal
    try {
      const current = await readNote(client, note.id, signal, note)
      if (!isCurrent()) return false
      saveDocument(current)
      return current.revision === note.revision && current.body === note.body
    } catch (error) {
      if (isCurrent()) failDocument(note.id, error)
      throw error
    } finally {
      if (verifying.current === signal) verifying.current = undefined
    }
  }

  function changeSelection(summary?: NoteEntry) {
    readSequence.current++
    lastDocument.current = undefined
    verifying.current = undefined
    setDocument(undefined)
    setSelectionSummary(summary)
  }

  return {
    catalog: currentCatalog,
    document: document?.key === noteId ? document : undefined,
    summary: currentCatalog?.value?.items.find(item => item.id === noteId) ?? (selectionSummary?.id === noteId ? selectionSummary : undefined),
    changeSelection,
    groups: groupsSupported ? groups : undefined,
    groupError: groupsSupported ? groupError : undefined,
    filterRevision,
    refresh,
    verify,
  }
}
