import { Button, Skeleton, Tooltip } from 'antd'
import { ChevronLeft, ChevronRight, SearchX } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NoteGroupEntry } from '@termous/remote-protocol'
import type { RemoteClient } from '#entities/remote-control'
import { remoteErrorText, type RemoteCopy } from '../model/copy'
import type { NoteFilters, NotePage } from '../model/remoteNotes'
import { RemoteFeedback } from './RemoteFeedback'
import { LibraryRow } from './RemoteLibraryCatalog'
import { RemoteNoteFilters } from './RemoteNoteFilters'
import styles from './RemoteLibrary.module.scss'

interface Props {
  client: RemoteClient
  copy: RemoteCopy
  page?: NotePage
  error?: unknown
  groups?: NoteGroupEntry[]
  groupError?: unknown
  filters: NoteFilters
  filterRevision: number
  tagsSupported: boolean
  selectedId: string
  pageNumber: number
  onFiltersChange(change: Partial<NoteFilters>): void
  onSelect(id: string): void
  onPrevious(): void
  onNext(offset: number): void
  onRetry(): void
}

export function RemoteNoteCatalog({ client, copy, page, error, groups, groupError, filters, filterRevision, tagsSupported,
  selectedId, pageNumber, onFiltersChange, onSelect, onPrevious, onNext, onRetry }: Props) {
  const { query, groupId, tag } = filters
  const [text, setText] = useState(query)
  const [composing, setComposing] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const next = text.trim()
    if (composing || next === query) return
    const timer = window.setTimeout(() => onFiltersChange({ query: next }), next ? 220 : 0)
    return () => window.clearTimeout(timer)
  }, [composing, onFiltersChange, query, text])
  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = 0 }, [query, groupId, tag, pageNumber])

  const nextOffset = page?.nextOffset ?? 0
  const retry = <Button size="small" onClick={onRetry}>{copy.retry}</Button>
  const filtered = Boolean(query || groupId || tag)
  function clearFilters() {
    setText('')
    onFiltersChange({ query: '', groupId: '', tag: '' })
  }

  return <aside className={styles.catalog} aria-label={copy.noteList}>
    <RemoteNoteFilters client={client} copy={copy} filters={filters} filterRevision={filterRevision} groups={groups} tagsSupported={tagsSupported}
      text={text} onTextChange={setText} onCompositionChange={setComposing} onFiltersChange={onFiltersChange} onRefresh={onRetry}
      onSearchSubmit={() => { if (!composing) onFiltersChange({ query: text.trim() }) }} />
    <div ref={scroll} className={styles['catalog-scroll']} aria-busy={!page && !error}>
      {Boolean(groupError) && <RemoteFeedback title={copy.noteGroupsUnavailable} message={remoteErrorText(copy, groupError)} action={retry} />}
      {Boolean(error) && <RemoteFeedback title={copy.notesUnavailable} message={remoteErrorText(copy, error)} action={retry} />}
      {!page && !error && <div className={styles['catalog-loading']} role="status" aria-label={copy.loadingNotes}>
        <Skeleton active title={false} paragraph={{ rows: 5, width: ['85%', '63%', '92%', '72%', '81%'] }} />
      </div>}
      {page && !page.items.length && !error && <div className={styles['catalog-empty']} role="status">
        <SearchX size={22} strokeWidth={1.6} aria-hidden="true" />
        <strong>{query || tag ? copy.noMatchingNotes : groupId ? copy.noNotesInGroup : copy.noNotes}</strong>
        {filtered && <Button type="link" size="small" onClick={clearFilters}>{copy.clearNoteFilters}</Button>}
      </div>}
      {page && page.items.length > 0 && <ul className={styles['item-list']}>
        {page.items.map(item => <LibraryRow key={item.id} kind="note" title={item.title}
          metadata={[item.group, ...(item.tags ?? []).map(tag => `#${tag}`)]} selected={item.id === selectedId} onSelect={() => onSelect(item.id)} />)}
      </ul>}
    </div>
    {(pageNumber > 1 || nextOffset > 0) && <div className={styles.pagination}>
      <Tooltip title={copy.previousPage}><Button type="text" size="small" aria-label={copy.previousPage} disabled={pageNumber === 1}
        icon={<ChevronLeft size={16} />} onClick={onPrevious} /></Tooltip>
      <span aria-live="polite">{copy.notePage.replace('{page}', String(pageNumber))}</span>
      <Tooltip title={copy.nextPage}><Button type="text" size="small" aria-label={copy.nextPage} disabled={!nextOffset}
        icon={<ChevronRight size={16} />} onClick={() => onNext(nextOffset)} /></Tooltip>
    </div>}
  </aside>
}
