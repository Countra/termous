import { Button, Skeleton, Spin } from 'antd'
import { ArrowLeft, BookOpen, FolderClosed, LockKeyhole } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { NoteMarkdown, type NoteInputBinding } from '#entities/note'
import type { RemoteClient } from '#entities/remote-control'
import { useElementWidth, useRafResizablePanelWidth } from '#shared/hooks'
import { SidebarResizeHandle } from '#shared/ui'
import { remoteErrorText, type RemoteCopy } from '../model/copy'
import { noteTagFilterCapability, ungroupedNotes, type NoteFilters } from '../model/remoteNotes'
import { useRemoteNotes } from '../model/useRemoteNotes'
import { RemoteFeedback } from './RemoteFeedback'
import { RemoteNoteCatalog } from './RemoteNoteCatalog'
import styles from './RemoteLibrary.module.scss'

interface Props {
  client: RemoteClient
  copy: RemoteCopy
  contextName?: string
  active?: boolean
  connected?: boolean
  capture?: () => NoteInputBinding | undefined
  onInsert?: (text: string, binding: NoteInputBinding) => boolean | 'queue_full'
}

interface Navigation extends NoteFilters { pages: number[]; noteId: string }

const defaultCatalogWidth = 208
const minCatalogWidth = 168
const maxCatalogWidth = 336
const minReaderWidth = 420

export function RemoteNotesWorkspace({ contextName, active = true, connected = true, ...props }: Props) {
  const [navigation, setNavigation] = useState<Navigation>({ query: '', groupId: '', tag: '', pages: [0], noteId: '' })
  return <section className={styles.workspace} data-embedded={contextName === undefined} hidden={!active} aria-label={props.copy.notes}>
    {contextName !== undefined && <header className={styles['workspace-header']}>
      <div className={styles.heading}><span className={styles['heading-mark']}><BookOpen size={21} strokeWidth={1.65} aria-hidden="true" /></span>
        <div><h1>{props.copy.notes}</h1><span title={contextName}>{contextName}</span></div>
      </div>
      <span className={styles['read-only']}><LockKeyhole size={13} aria-hidden="true" />{props.copy.readOnly}</span>
    </header>}
    {active && (connected
      ? <RemoteNoteBrowser {...props} navigation={navigation} setNavigation={setNavigation} />
      : <div className={styles['reader-state']} role="status"><Spin /><strong>{props.copy.recovering}</strong></div>)}
  </section>
}

function RemoteNoteBrowser({ client, copy, capture, onInsert, navigation, setNavigation }: Omit<Props, 'contextName' | 'active' | 'connected'> & {
  navigation: Navigation
  setNavigation: Dispatch<SetStateAction<Navigation>>
}) {
  const { query, groupId, tag, pages, noteId } = navigation
  const offset = pages[pages.length - 1] ?? 0
  const tagsSupported = client.connection.capabilities?.includes(noteTagFilterCapability) === true
  const filters = { query, groupId, tag: tagsSupported ? tag : '' }
  const resetCatalogAfterInvalidation = useCallback(() => {
    setNavigation(previous => previous.tag || previous.pages.length > 1 ? { ...previous, tag: '', pages: [0] } : previous)
  }, [setNavigation])
  const state = useRemoteNotes(client, { ...filters, offset }, noteId, resetCatalogAfterInvalidation)
  const page = state.catalog?.value
  const note = state.document?.value
  const { summary } = state
  const browser = useRef<HTMLDivElement>(null)
  const reader = useRef<HTMLElement>(null)
  const catalog = useRef<HTMLDivElement>(null)
  const catalogId = useId()
  const scroll = useRef<HTMLDivElement>(null)
  const nextFocus = useRef<'reader' | 'catalog' | undefined>(undefined)
  const browserWidth = Math.floor(useElementWidth(browser))
  const compact = browserWidth > 0 && browserWidth < defaultCatalogWidth + minReaderWidth
  const resizeEnabled = browserWidth > 0 && !compact
  const catalogLimit = resizeEnabled ? Math.min(maxCatalogWidth, browserWidth - minReaderWidth) : maxCatalogWidth
  const catalogResize = useRafResizablePanelWidth({
    storageKey: 'termous.remote-notes.catalog-width.v1', defaultWidth: defaultCatalogWidth,
    minWidth: minCatalogWidth, maxWidth: catalogLimit, side: 'left', enabled: resizeEnabled,
    targetRef: browser, cssVariableName: '--workspace-sidebar-width',
  })

  const changeFilters = useCallback((change: Partial<NoteFilters>) => {
    setNavigation(previous => {
      const next = { ...previous, ...change }
      if (next.query === previous.query && next.groupId === previous.groupId && next.tag === previous.tag) return previous
      return { ...next, pages: [0] }
    })
  }, [setNavigation])

  useEffect(() => {
    if (!groupId || groupId === ungroupedNotes || !state.groups || state.groups.some(group => group.id === groupId)) return
    changeFilters({ groupId: '' })
  }, [groupId, state.groups, changeFilters])

  useEffect(() => {
    if (offset > 0 && page && page.items.length === 0) {
      setNavigation(previous => ({ ...previous, pages: [0] }))
    }
  }, [offset, page, setNavigation])

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
    if (nextFocus.current === 'reader') reader.current?.focus({ preventScroll: true })
    if (nextFocus.current === 'catalog') catalog.current?.querySelector('input')?.focus({ preventScroll: true })
    nextFocus.current = undefined
  }, [noteId])

  function select(id: string) {
    if (id === noteId) { reader.current?.focus({ preventScroll: true }); return }
    state.changeSelection(page?.items.find(item => item.id === id))
    nextFocus.current = id ? 'reader' : 'catalog'
    setNavigation(previous => ({ ...previous, noteId: id }))
  }

  const error = state.document?.error
  return <div ref={browser} className={styles.browser} data-layout={compact ? 'compact' : 'split'} data-reading={Boolean(noteId)}>
    <div id={catalogId} ref={catalog} className={styles['catalog-pane']}>
      <RemoteNoteCatalog client={client} copy={copy} page={page} error={state.catalog?.error} groups={state.groups} groupError={state.groupError}
        filters={filters} filterRevision={state.filterRevision} tagsSupported={tagsSupported} selectedId={noteId} pageNumber={pages.length}
        onSelect={select} onRetry={state.refresh} onFiltersChange={changeFilters}
        onPrevious={() => setNavigation(previous => previous.pages.length > 1 ? { ...previous, pages: previous.pages.slice(0, -1) } : previous)}
        onNext={next => setNavigation(previous => (previous.pages[previous.pages.length - 1] ?? 0) < next ? { ...previous, pages: [...previous.pages, next] } : previous)} />
    </div>
    {resizeEnabled && <SidebarResizeHandle controls={catalogId} resize={catalogResize} />}
    <section ref={reader} className={styles.reader} tabIndex={-1} aria-label={note?.title ?? copy.openNotePrompt}>
      {noteId && <div className={styles['reader-back']}>
        <Button type="text" size="small" icon={<ArrowLeft size={16} />} onClick={() => select('')}>{copy.backToNotes}</Button>
      </div>}
      <div ref={scroll} className={styles['reader-scroll']}>
        {!noteId ? <div className={styles['reader-state']}>
          <span className={styles['reader-mark']}><BookOpen size={27} strokeWidth={1.45} aria-hidden="true" /></span>
          <strong>{copy.openNotePrompt}</strong>
        </div> : <div className={styles.document}>
          {Boolean(error) && <RemoteFeedback title={note ? undefined : copy.noteUnavailable} message={remoteErrorText(copy, error)}
            action={<Button size="small" onClick={state.refresh}>{copy.retry}</Button>} />}
          {!note && !error && <div className={styles['document-loading']} role="status" aria-label={copy.loadingNotes}>
            <Skeleton active paragraph={{ rows: 5 }} />
          </div>}
          {note && <article className={styles.article} key={note.id}>
            <header className={styles['article-header']}>
              {summary?.group && <div className={styles['article-group']}><FolderClosed size={14} strokeWidth={1.7} aria-hidden="true" />{summary.group}</div>}
              <h2>{note.title}</h2>
              {Boolean(summary?.tags?.length) && <div className={styles.tags}>
                {Array.from(new Set(summary?.tags)).map(tag => <span key={tag}>{tag}</span>)}
              </div>}
            </header>
            {note.body.trim() ? <NoteMarkdown body={note.body} noteId={note.id} revision={note.revision ?? note.body}
              target={onInsert && capture ? { id: client.connection.id, capture, insert: onInsert, maxBytes: 16384,
                verify: signal => state.verify(note, signal) } : undefined} /> : <p className={styles['empty-body']}>{copy.noteEmptyBody}</p>}
          </article>}
        </div>}
      </div>
    </section>
  </div>
}
