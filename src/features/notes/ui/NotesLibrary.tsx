import { Alert, App, Button, Drawer, Popconfirm, Skeleton, Tooltip } from 'antd'
import { ArrowLeft, BookOpen, Check, FolderClosed, NotebookPen, Pencil, Plus, Trash2 } from 'lucide-react'
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ForwardInstance } from '#entities/forward'
import { noteResourceKey, ungroupedNoteScope, type Note, type NoteDraft, type NoteFilter, type NoteGateway, type NoteInputBinding, type NoteReference, type NoteResource, type NoteSummary } from '#entities/note'
import { TermousApiError } from '#shared/api'
import { useElementWidth, usePersistentBooleanState, usePersistentJsonState, useRafResizablePanelWidth } from '#shared/hooks'
import { PanelToggleButton, SidebarResizeHandle } from '#shared/ui'
import { useNoteDetail, useNoteGroups, useNoteList } from '../model/useNoteLibrary'
import type { NoteDropTarget } from '../model/useNoteSidebarDrag'
import { NoteEditor } from './NoteEditor'
import { NoteGroupsDialog } from './NoteGroupsDialog'
import { NoteReader } from './NoteReader'
import { NotesSidebar } from './NotesSidebar'
import styles from './NotesLibrary.module.scss'

const minSidebarWidth = 240
const maxSidebarWidth = 480
const documentMinWidth = 380
const sidebarBreakpoint = 660

interface EditingNote {
  original?: {id: string; revision: number}
  draft: NoteDraft
  dirty: boolean
}

export function NotesLibrary({api, resources, forwards, initialTarget, onDirtyChange, onBusyChange, syncEpoch, terminal}: {
  api: NoteGateway; resources: NoteResource[]; forwards: ForwardInstance[]; initialTarget?: NoteReference
  onDirtyChange: (dirty: boolean) => void; syncEpoch: number
  onBusyChange?: (busy: boolean) => void
  terminal?: {targets: (note: Note) => {value: string; label: string}[]; capture: (sessionId?: string) => NoteInputBinding | undefined;
    insert: (note: Note, text: string, sessionId: string | undefined, binding: NoteInputBinding) => boolean}
}) {
  const { t } = useTranslation()
  const { modal, message } = App.useApp()
  const [epoch, setEpoch] = useState(0)
  const [selectedGroup, setGroup] = useState('')
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')
  const [target, setTarget] = useState<NoteReference | undefined>(initialTarget)
  const resourceKey = target && noteResourceKey(target)
  const [id, setId] = useState('')
  const [editing, setEditing] = useState<EditingNote>()
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [operation, setOperation] = useState<'save' | 'delete' | 'organize'>()
  const busy = operation !== undefined
  const [groupDialog, setGroupDialog] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistentBooleanState('termous.notes.sidebar-collapsed.v1', false)
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(false)
  const [manualScopes, setManualScopes] = usePersistentJsonState<string[]>('termous.notes.manual-order.v1', [],
    stored => Array.isArray(stored) ? stored.filter((scope): scope is string => typeof scope === 'string') : [])
  const sidebarId = useId()
  const drawerSidebarId = `${sidebarId}-drawer`
  const libraryRef = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const resource = resources.find(item => noteResourceKey(item) === resourceKey)
  const q = useDeferredValue(query.trim())
  const tagQuery = useDeferredValue(tag.trim())
  const { groups, error: groupError } = useNoteGroups(api, epoch + syncEpoch)
  const group = selectedGroup === ungroupedNoteScope || groups.some(item => item.id === selectedGroup) ? selectedGroup : ''
  const groupName = group === ungroupedNoteScope ? t('notes.ungrouped') : groups.find(item => item.id === group)?.name ?? t('notes.all')
  const sort = manualScopes.includes(group) ? 'manual' : undefined
  const filter = useMemo<NoteFilter>(() => ({
    q, group_id: group, tag: tagQuery, kind: target?.kind, resource_id: target?.id, host_id: resource?.hostId,
  }), [q, group, tagQuery, target?.kind, target?.id, resource?.hostId])
  const list = useNoteList(api, filter, epoch + syncEpoch, sort)
  const reorderable = !busy && !list.loading && !list.error && !q && !tagQuery && !target && !query.trim() && !tag.trim()
  const detail = useNoteDetail(api, id, epoch + syncEpoch)
  const note = detail?.note
  const showEditor = Boolean(editing)
  const reading = showEditor || Boolean(id)
  const libraryWidth = useElementWidth(libraryRef)
  const sidebarInDrawer = libraryWidth > 0 && libraryWidth <= sidebarBreakpoint
  const resizeEnabled = !sidebarCollapsed && libraryWidth > sidebarBreakpoint
  const sidebarLimit = libraryWidth
    ? Math.min(maxSidebarWidth, Math.max(minSidebarWidth, libraryWidth - documentMinWidth)) : maxSidebarWidth
  const sidebarResize = useRafResizablePanelWidth({
    storageKey: 'termous.notes.sidebar-width.v1',
    defaultWidth: Math.round(Math.min(318, Math.max(260, libraryWidth * 0.3))),
    minWidth: minSidebarWidth, maxWidth: sidebarLimit,
    side: 'left', targetRef: libraryRef, cssVariableName: '--notes-expanded-sidebar-width', enabled: resizeEnabled,
  })
  const drawerVisible = sidebarInDrawer && sidebarDrawerOpen
  const sidebarExpanded = sidebarInDrawer ? drawerVisible : !sidebarCollapsed
  const sidebarLabel = t(sidebarExpanded ? 'notes.hideSidebar' : 'notes.showSidebar')
  const noteGroupName = note?.group_id
    ? groups.find(item => item.id === note.group_id)?.name ?? t('notes.missingGroup')
    : t('notes.ungrouped')
  const refresh = () => setEpoch(value => value + 1)
  useEffect(() => {
    if (!sidebarInDrawer) setSidebarDrawerOpen(false)
    else if (!reading) setSidebarDrawerOpen(true)
  }, [sidebarInDrawer, reading])
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0
  }, [id, showEditor])
  useEffect(() => {
    onBusyChange?.(busy)
    return () => onBusyChange?.(false)
  }, [busy, onBusyChange])
  useEffect(() => {
    onDirtyChange(Boolean(editing?.dirty || busy))
    return () => onDirtyChange(false)
  }, [onDirtyChange, editing?.dirty, busy])
  function leaveEditor(action: () => void) {
    if (busy) return
    const proceed = () => { setEditing(undefined); setConflict(false); setError(''); action() }
    if (editing?.dirty) modal.confirm({title: t('notes.discard'), okText: t('notes.discardAction'), cancelText: t('notes.cancel'), onOk: proceed})
    else proceed()
  }
  function begin(value?: Note) {
    const draft = {title: value?.title ?? '', body: value?.body ?? '', group_id: value?.group_id ?? (group === ungroupedNoteScope ? '' : group),
      tags: value?.tags ?? [], references: value?.references ?? (resource ? [{kind: resource.kind, id: resource.id}] : [])}
    setEditing({original: value && {id: value.id, revision: value.revision}, draft, dirty: false})
    setError(''); setConflict(false)
  }
  async function save(copy = false) {
    if (!editing || busy) return
    setOperation('save')
    try {
      const saved = await api.save(editing.draft, copy ? undefined : editing.original)
      setEditing(undefined); setId(saved.id); setError(''); setConflict(false); refresh()
    } catch (reason) {
      setConflict(reason instanceof TermousApiError && [404, 409].includes(reason.status))
      setError(String(reason))
    } finally { setOperation(undefined) }
  }
  async function remove(value: Note) {
    if (busy) return
    setOperation('delete')
    try { await api.remove(value.id, value.revision); setId('') }
    catch (reason) { void message.error(String(reason)) }
    finally { setOperation(undefined); refresh() }
  }
  function changeSort(manual: boolean) {
    setManualScopes(current => manual === current.includes(group) ? current
      : manual ? [...current, group] : current.filter(scope => scope !== group))
  }
  async function moveNote(source: NoteSummary, destination: NoteDropTarget) {
    if (busy || (destination.kind === 'note' && !reorderable)) return
    setOperation('organize')
    try {
      if (destination.kind === 'note') {
        await api.place(source.id, {
          group_id: group, anchor_id: destination.id, after: destination.after, expected_revision: source.revision, sort,
        })
        changeSort(true)
        return
      }
      const toUngrouped = destination.id === ungroupedNoteScope
      const targetGroup = groups.find(item => item.id === destination.id)
      if (!toUngrouped && !targetGroup) return
      const groupId = toUngrouped ? '' : destination.id
      const current = await api.get(source.id)
      if (current.revision !== source.revision) {
        void message.warning(t('notes.positionConflict'))
        return
      }
      if (current.group_id === groupId) return
      const {title, body, tags, references} = current
      const saved = await api.save({title, body, tags, references, group_id: groupId}, {id: current.id, revision: current.revision})
      // 同一基线上的移动只推进草稿版本和分组，保留未保存的编辑内容。
      setEditing(draft => draft?.original?.id === saved.id && draft.original.revision === current.revision
        ? {...draft, original: {id: saved.id, revision: saved.revision}, draft: {...draft.draft, group_id: saved.group_id}}
        : draft)
      void message.success(t('notes.movedToGroup', {name: targetGroup?.name ?? t('notes.ungrouped')}))
    } catch (reason) {
      if (reason instanceof TermousApiError && [404, 409].includes(reason.status)) void message.warning(t('notes.positionConflict'))
      else void message.error(String(reason))
    } finally {
      setOperation(undefined)
      refresh()
    }
  }
  const emptyLibrary = !group && !q && !tagQuery && !target && !list.loading && !list.error && list.items.length === 0
  const closeSidebarDrawer = () => setSidebarDrawerOpen(false)
  const create = () => leaveEditor(() => {
    begin()
    closeSidebarDrawer()
  })
  const readingError = editing ? undefined : detail?.error
  const renderSidebar = (inDrawer: boolean) => (
    <NotesSidebar id={inDrawer ? drawerSidebarId : sidebarId} collapsed={inDrawer ? !drawerVisible : sidebarCollapsed}
      close={inDrawer ? closeSidebarDrawer : undefined} busy={busy} groups={groups} group={group}
      groupName={groupName} groupError={groupError} list={list} selectedId={editing?.original?.id ?? (editing ? '' : id)}
      query={query} tag={tag} resourceKey={resourceKey} resources={resources} manual={sort === 'manual'} reorderable={reorderable}
      changeQuery={setQuery} changeTag={setTag} changeSort={changeSort} moveNote={(source, destination) => void moveNote(source, destination)}
      selectGroup={next => {
        if (busy || next === group) return
        setGroup(next)
        if (!editing) setId('')
      }}
      selectResource={key => setTarget(resources.find(item => noteResourceKey(item) === key))}
      selectNote={next => leaveEditor(() => {
        setId(next)
        closeSidebarDrawer()
      })}
      create={create} refresh={refresh} manageGroups={() => setGroupDialog(true)} />
  )

  return (
    <section aria-label={t('notes.title')} className={styles.frame}>
      <div ref={libraryRef} className={styles.library} data-sidebar-collapsed={sidebarCollapsed || undefined}
        data-sidebar-overlay={sidebarInDrawer || undefined}>
        <Tooltip title={sidebarLabel} placement="bottomLeft">
          <PanelToggleButton aria-label={sidebarLabel} className={styles['sidebar-toggle']} side="left" expanded={sidebarExpanded}
            aria-controls={sidebarInDrawer ? drawerVisible ? drawerSidebarId : undefined : sidebarId}
            onClick={() => {
              if (sidebarInDrawer) setSidebarDrawerOpen(open => !open)
              else setSidebarCollapsed(collapsed => !collapsed)
            }} />
        </Tooltip>
        {!sidebarInDrawer && <div className={styles['sidebar-slot']} inert={sidebarCollapsed} aria-hidden={sidebarCollapsed || undefined}>
          {renderSidebar(false)}
        </div>}
        {resizeEnabled && <SidebarResizeHandle controls={sidebarId} resize={sidebarResize} />}

        <section className={styles.workspace} aria-label={t(editing ? 'notes.editing' : 'notes.reading')}>
          {reading && <header className={styles['workspace-bar']}>
            <div className={styles['workspace-location']}>
              {sidebarInDrawer && <Button type="text" aria-label={t('notes.back')} title={t('notes.back')} disabled={busy}
                icon={<ArrowLeft size={17} />} onClick={() => leaveEditor(() => setId(''))} />}
              {editing ? <span className={styles['location-label']}>{t(editing.original ? 'notes.editing' : 'notes.new')}</span> :
                note && <div className={styles['location-path']}>
                  <FolderClosed size={14} />
                  <span className={styles['location-label']} title={noteGroupName}>{noteGroupName}</span>
                </div>}
            </div>
            <div className={styles['workspace-actions']}>
              {editing ? <>
                <Button type="text" disabled={busy} onClick={() => leaveEditor(() => {})}>{t('notes.cancel')}</Button>
                <Button type="primary" loading={operation === 'save'} disabled={!editing.draft.title.trim() || operation === 'organize'} icon={<Check size={15} />}
                  onClick={() => void save(conflict)}>{t(conflict ? 'notes.saveCopy' : 'notes.save')}</Button>
              </> : note && <>
                <Button icon={<Pencil size={14} />} disabled={busy} onClick={() => begin(note)}>{t('notes.edit')}</Button>
                <Popconfirm title={t('notes.deleteNote')} onConfirm={() => remove(note)}>
                  <Button type="text" disabled={busy} danger aria-label={t('notes.remove')}
                    title={t('notes.remove')} icon={<Trash2 size={16} />} />
                </Popconfirm>
              </>}
            </div>
          </header>}

          {(editing ? error : readingError) && (
            <div className={styles.feedback}>
              <Alert showIcon type={readingError && note ? 'warning' : 'error'}
                title={editing && conflict ? t('notes.conflict') : error || readingError}
                action={readingError ? <Button size="small" type="text" onClick={refresh}>{t('notes.retry')}</Button> : undefined} />
            </div>
          )}

          <div className={styles['workspace-scroll']} ref={content}>
            {editing ? (
              <NoteEditor draft={editing.draft} groups={groups} resources={resources} busy={busy}
                change={draft => setEditing(current => current && { ...current, draft, dirty: true })} />
            ) : note ? (
              <NoteReader key={note.id} variant="library" note={note} resources={resources} forwards={forwards} verify={detail.verify}
                terminalTargets={terminal?.targets(note)} capture={terminal?.capture}
                insert={terminal && ((text, sessionId, binding) => terminal.insert(note, text, sessionId, binding))} />
            ) : id ? (
              !readingError && <div className={styles['reader-skeleton']} aria-busy="true"><Skeleton active paragraph={{ rows: 5 }} /></div>
            ) : (
              <div className={styles.empty}>
                <span className={styles['empty-icon']}>
                  {emptyLibrary ? <NotebookPen size={27} strokeWidth={1.5} /> : <BookOpen size={27} strokeWidth={1.5} />}
                </span>
                <h3>{t(emptyLibrary ? 'notes.emptyLibrary' : 'notes.select')}</h3>
                {emptyLibrary && <Button icon={<Plus size={15} />} onClick={create}>{t('notes.new')}</Button>}
              </div>
            )}
          </div>
        </section>
      </div>
      <Drawer placement="left" size="min(320px, 100vw)" open={drawerVisible}
        aria-label={t('notes.sidebar')} className={styles.drawer} closable={false} destroyOnHidden onClose={closeSidebarDrawer}>
        {renderSidebar(true)}
      </Drawer>
      {groupDialog && <NoteGroupsDialog api={api} groups={groups} close={() => setGroupDialog(false)}
        changed={removed => { if (removed === group) setGroup(''); refresh() }} />}
    </section>
  )
}
