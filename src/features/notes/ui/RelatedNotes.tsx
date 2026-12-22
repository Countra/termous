import { Alert, Button, Input, Skeleton, Tooltip, type InputRef } from 'antd'
import { ArrowLeft, ArrowUpRight, BookOpen, ChevronDown, Ellipsis, FileText, Link2, NotebookPen, Pencil, Plus, RefreshCw, Search, SearchX, Trash2 } from 'lucide-react'
import { Activity, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createNoteEdit, matchesNoteTerminal, NoteNavigation, type Note, type NoteEditState, type NoteFilter, type NoteGateway, type NoteInputBinding, type NoteReference, type NoteResource } from '#entities/note'
import { TermousApiError } from '#shared/api'
import { ActionDropdown, ConfirmDialog, uiStyles, WorkspaceEmptyState } from '#shared/ui'
import { useNoteDetail, useNoteList } from '../model/useNoteLibrary'
import { NoteReader } from './NoteReader'
import { NoteReferences } from './NoteReferences'
import { RelatedNoteEditor } from './RelatedNoteEditor'
import { RelatedNotesList } from './RelatedNotesList'
import styles from './RelatedNotes.module.scss'

interface RelatedNotesProps {
  api: NoteGateway
  hostId?: string
  sshId?: string
  scopeTitle?: string
  resources: NoteResource[]
  capture?: () => NoteInputBinding | undefined
  insert?: (text: string, binding: NoteInputBinding) => boolean
  syncEpoch: number
  active?: boolean
}

export function RelatedNotes({ hostId, sshId, active = true, ...props }: RelatedNotesProps) {
  const { t } = useTranslation()
  return <Activity mode={active ? 'visible' : 'hidden'}>
    {hostId ? <SessionNotes key={`${hostId}:${sshId ?? ''}`} {...props} hostId={hostId} sshId={sshId} active={active} />
      : <section className={styles.pane} aria-label={t('notes.title')}>
          <WorkspaceEmptyState icon={<NotebookPen size={20} aria-hidden="true" />}
            title={t('notes.workbench.introTitle')} description={t('notes.workbench.emptyHint')} />
        </section>}
  </Activity>
}

function SessionNotes({ api, sshId, hostId, scopeTitle, resources, capture, insert, syncEpoch, active }: RelatedNotesProps & { hostId: string; active: boolean }) {
  const { t } = useTranslation()
  const openLibrary = useContext(NoteNavigation)
  const [epoch, setEpoch] = useState(0)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<{ id: string; edit?: boolean }>({ id: '' })
  const { id, edit } = selection
  const [editor, setEditor] = useState<NoteEditState>()
  const [deletion, setDeletion] = useState<{ note: Note; error?: string }>()
  const [deleting, setDeleting] = useState(false)
  const [notice, setNotice] = useState('')
  const deleteInFlight = useRef(false)
  const searchField = useRef<InputRef>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const listTop = useRef(0)
  const returningTo = useRef('')
  const keyword = search.trim()
  const searchPending = keyword !== query
  const filter = useMemo<NoteFilter>(() => ({
    kind: sshId ? 'ssh_profile' : 'host', resource_id: sshId || hostId, host_id: hostId, q: query,
  }), [hostId, sshId, query])
  const scope: NoteReference = { kind: sshId ? 'ssh_profile' : 'host', id: sshId || hostId }
  const scopeResource = resources.find(resource => resource.kind === scope.kind && resource.id === scope.id)
  const scopeName = scopeResource?.label || scopeTitle || scope.id
  const list = useNoteList(api, filter, epoch + syncEpoch)
  const detail = useNoteDetail(api, id, epoch + syncEpoch)
  const connection = { kind: 'ssh', status: 'connected', host_id: hostId, ssh_profile_id: sshId }
  const note = detail?.note && matchesNoteTerminal(detail.note.references ?? [], connection) ? detail.note : undefined
  const editable = note && !detail?.error ? note : undefined
  const visibleItems = searchPending ? [] : list.items
  const listLoading = searchPending || list.loading
  const noItems = !listLoading && !list.error && visibleItems.length === 0
  const empty = noItems && !query
  const refresh = () => setEpoch(value => value + 1)

  useEffect(() => {
    if (!searchPending) return
    const timer = window.setTimeout(() => setQuery(keyword), 220)
    return () => window.clearTimeout(timer)
  }, [keyword, searchPending])

  useLayoutEffect(() => {
    if (id || editor || !scroll.current) return
    scroll.current.scrollTop = listTop.current
    if (returningTo.current) {
      const rows = scroll.current.querySelectorAll<HTMLButtonElement>('[data-note-id]')
      const row = Array.from(rows).find(button => button.dataset.noteId === returningTo.current)
      returningTo.current = ''
      row?.focus({ preventScroll: true })
    }
  }, [id, editor])

  useLayoutEffect(() => {
    if (!edit || !editable) return
    setSelection({ id: editable.id })
    setEditor(createNoteEdit(editable))
  }, [edit, editable])

  function changeSearch(value: string) {
    setSearch(value)
    const next = value.trim()
    if (!next) setQuery('')
    if (next === keyword) return
    listTop.current = 0
    if (scroll.current) scroll.current.scrollTop = 0
  }

  function clearSearch() {
    changeSearch('')
    searchField.current?.focus()
  }

  function readNote(next: string, quickEdit = false) {
    setNotice('')
    setSelection({ id: next, edit: quickEdit })
  }

  function beginEdit(original?: Note) {
    setEditor(createNoteEdit(original, { group_id: '', references: [scope] }))
  }

  if (editor) {
    const defaultSshId = scopeResource?.kind === 'ssh_profile' && (!scopeResource.hostId || scopeResource.hostId === hostId)
      ? scopeResource.id : undefined
    const close = () => setEditor(current => current === editor ? undefined : current)
    return <section className={styles.pane} aria-label={t('notes.title')} data-workbench-note-editor={active || undefined}>
      <RelatedNoteEditor api={api} defaultSshId={defaultSshId} initial={editor} resources={resources}
        scopeName={scopeName} active={active} onClose={close}
        onOpenFullEditor={openLibrary ? request => openLibrary(scope, request) : undefined}
        onSaved={saved => {
          detail?.acceptSaved(saved)
          readNote(matchesNoteTerminal(saved.references, connection) ? saved.id : '')
          refresh()
        }} />
    </section>
  }

  async function removeNote() {
    if (!deletion || deleteInFlight.current) return
    deleteInFlight.current = true
    setDeleting(true)
    try {
      await api.remove(deletion.note.id, deletion.note.revision)
      setDeletion(undefined)
      readNote('')
      refresh()
    } catch (reason) {
      if (reason instanceof TermousApiError && [404, 409, 410].includes(reason.status)) {
        setDeletion(undefined)
        setNotice(t('notes.workbench.deleteChanged'))
        refresh()
      } else {
        setDeletion({ ...deletion, error: String(reason) })
      }
    } finally {
      deleteInFlight.current = false
      setDeleting(false)
    }
  }

  const retry = <Button type="text" size="small" onClick={refresh}>{t('notes.retry')}</Button>
  const actions = <div className={styles.actions}>
    {id ? editable && <Button size="small" icon={<Pencil size={14} />} onClick={() => beginEdit(editable)}>{t('notes.edit')}</Button>
      : <Tooltip title={t('notes.new')}>
        <Button className={styles.create} size="small" type="primary" aria-label={t('notes.new')} icon={<Plus size={16} aria-hidden="true" />}
          onClick={() => beginEdit()}>
          <span className={styles['create-label']}>{t('notes.workbench.create')}</span>
        </Button>
      </Tooltip>}
    <ActionDropdown placement="bottomRight" menu={{ items: [
      ...(editable && openLibrary ? [{ key: 'full-editor', icon: <ArrowUpRight size={15} />, label: t('notes.workbench.fullEditor'),
        onClick: () => openLibrary(scope, createNoteEdit(editable)) }] : []),
      ...(openLibrary ? [{ key: 'library', icon: <BookOpen size={15} />, label: t('notes.openLibrary'), onClick: () => openLibrary(scope) }] : []),
      { key: 'refresh', icon: <RefreshCw size={14} />, label: t('notes.refresh'), onClick: () => { setNotice(''); refresh() } },
      ...(editable ? [{ key: 'delete', icon: <Trash2 size={14} />, label: t('notes.removeNote'), danger: true, onClick: () => setDeletion({ note: editable }) }] : []),
    ] }}>
      <Button className={styles['menu-button']} size="small" type="text" aria-haspopup="menu" aria-label={t('notes.workbench.more')}
        title={t('notes.workbench.more')} icon={<Ellipsis size={17} aria-hidden="true" />} />
    </ActionDropdown>
  </div>

  return <section className={styles.pane} aria-label={t('notes.title')}>
    {id ? <header className={styles.header}>
      <Button size="small" type="text" icon={<ArrowLeft size={16} />} onClick={() => {
        returningTo.current = id
        readNote('')
      }}>{t('notes.back')}</Button>
      {actions}
    </header> : <header className={styles['list-header']}>
      <div className={styles['list-tools']}>
        <Input ref={searchField} className={`${uiStyles['search-input']} ${uiStyles['compact-search-input']} termous-search-input`}
          allowClear variant="borderless" prefix={<Search size={14} aria-hidden="true" />}
          aria-label={t('notes.search')} placeholder={t('notes.searchShort')}
          value={search} onChange={event => changeSearch(event.target.value)}
          onPressEnter={event => {
            if (!event.nativeEvent.isComposing && event.keyCode !== 229) setQuery(keyword)
          }}
          onKeyDown={event => {
            if (event.key !== 'Escape' || !search || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            event.stopPropagation()
            clearSearch()
          }} />
        {actions}
      </div>
      <div className={styles.scope} title={scopeName}>
        <Link2 size={13} aria-hidden="true" /><span>{scopeTitle || scopeName}</span>
      </div>
    </header>}
    <div key={id ? `note-${id}` : 'list'} ref={scroll} className={styles.scroll} data-view={id ? 'note' : 'list'}
      aria-busy={!id && listLoading || undefined}
      onScroll={event => { if (active && !id) listTop.current = event.currentTarget.scrollTop }}>
      {notice && <Alert showIcon closable type="warning" title={notice} onClose={() => setNotice('')} />}
      {id ? <>
        {detail?.error && <Alert showIcon type={note ? 'warning' : 'error'} title={detail.error} action={retry} />}
        {note ? <NoteReader key={id} note={note} variant="workbench" capture={capture} verify={detail?.verify} insert={insert}
          references={<NoteReferences references={note.references} resources={resources} />} />
          : detail?.note ? <WorkspaceEmptyState icon={<FileText size={20} aria-hidden="true" />} title={t('notes.unlinked')} />
          : !detail?.error && <Skeleton active title={false} paragraph={{ rows: 4 }} />}
      </> : <>
        {!searchPending && list.error && <Alert showIcon type="error" title={list.error} action={retry} />}
        {noItems && query && <div role="status">
          <WorkspaceEmptyState className={styles['no-results']} icon={<SearchX size={18} aria-hidden="true" />} title={t('notes.noResults')}
            action={<Button size="small" type="text" onClick={clearSearch}>{t('notes.workbench.clearSearch')}</Button>} />
        </div>}
        {empty && <WorkspaceEmptyState icon={<NotebookPen size={20} aria-hidden="true" />} title={t('notes.workbench.emptyTitle')}
          description={t('notes.workbench.emptyHint')} />}
        {visibleItems.length > 0 && <RelatedNotesList items={visibleItems} query={query} onOpen={readNote} />}
        {listLoading && visibleItems.length === 0 && <Skeleton active title={false} paragraph={{ rows: 3 }} />}
        {!searchPending && list.next !== undefined && <Button className={styles.more} size="small" type="text" loading={list.loading}
          icon={<ChevronDown size={14} aria-hidden="true" />} iconPlacement="end" onClick={() => void list.load(list.next)}>{t('notes.loadMore')}</Button>}
      </>}
    </div>
    <ConfirmDialog open={active && !!deletion} title={t('notes.deleteNote')} danger confirmLoading={deleting}
      description={deletion && <>
        {t('notes.workbench.deleteDescription', { name: deletion.note.title })}
        {deletion.error && <Alert type="error" showIcon title={deletion.error} />}
      </>}
      confirmLabel={t('notes.remove')} cancelLabel={t('notes.cancel')}
      onCancel={() => setDeletion(undefined)} onConfirm={() => void removeNote()} />
  </section>
}
