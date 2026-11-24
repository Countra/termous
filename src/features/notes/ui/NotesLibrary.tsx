import { Alert, App, Button, Drawer, Popconfirm, Skeleton, Tooltip } from 'antd'
import { Check, Pencil, Trash2 } from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createNoteEdit, noteResourceKey, ungroupedNoteScope, type Note, type NoteDraft, type NoteEditState, type NoteFilter, type NoteGateway, type NoteInputBinding, type NoteLibraryIntent, type NoteResource, type NoteSummary } from '#entities/note'
import { TermousApiError } from '#shared/api'
import { useElementWidth, usePersistentBooleanState, usePersistentJsonState, useRafResizablePanelWidth } from '#shared/hooks'
import { ConfirmDialog, PanelToggleButton, SidebarResizeHandle } from '#shared/ui'
import { useNoteDetail, useNoteGroups, useNoteList } from '../model/useNoteLibrary'
import { useRecentNotes } from '../model/useRecentNotes'
import type { NoteDropTarget } from '../model/useNoteSidebarDrag'
import { NoteEditor } from './NoteEditor'
import { NoteGroupsDialog } from './NoteGroupsDialog'
import { NoteLibraryHome } from './NoteLibraryHome'
import { NoteProperties } from './NoteProperties'
import { NoteReader } from './NoteReader'
import { NoteReferences } from './NoteReferences'
import { NoteWorkspace } from './NoteWorkspace'
import workspaceStyles from './NoteWorkspace.module.scss'
import { NotesSidebar } from './NotesSidebar'
import styles from './NotesLibrary.module.scss'

const minSidebarWidth = 240
const maxSidebarWidth = 480
const documentMinWidth = 380
const sidebarBreakpoint = 660

export function NotesLibrary({api, resources, resourceIntent, onBusyChange, syncEpoch, terminal}: {
  api: NoteGateway; resources: NoteResource[]; resourceIntent?: NoteLibraryIntent
  syncEpoch: number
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
  const [target, setTarget] = useState(resourceIntent?.target)
  const handledResourceIntent = useRef(resourceIntent?.editor ? undefined : resourceIntent)
  const resourceKey = target && noteResourceKey(target)
  const [id, setId] = useState('')
  const [editing, setEditing] = useState<NoteEditState & {key: number}>()
  const [editConfirmation, setEditConfirmation] = useState<NoteLibraryIntent>()
  const editorSequence = useRef(0)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [operation, setOperation] = useState<'save' | 'delete' | 'organize'>()
  const busy = operation !== undefined
  const [groupDialog, setGroupDialog] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistentBooleanState('termous.notes.sidebar-collapsed.v1', false)
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(Boolean(resourceIntent))
  const [manualScopes, setManualScopes] = usePersistentJsonState<string[]>('termous.notes.manual-order.v1', [],
    stored => Array.isArray(stored) ? stored.filter((scope): scope is string => typeof scope === 'string') : [])
  const sidebarId = useId()
  const drawerSidebarId = `${sidebarId}-drawer`
  const libraryRef = useRef<HTMLDivElement>(null)
  const discardDialog = useRef<ReturnType<typeof modal.confirm>>(undefined)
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
  const recent = useRecentNotes({api, id, note, unavailable: detail?.unavailable, catalogEpoch: epoch + syncEpoch, home: !reading})
  const libraryWidth = useElementWidth(libraryRef)
  const sidebarInDrawer = libraryWidth > 0 && libraryWidth <= sidebarBreakpoint
  const sidebarDocked = libraryWidth > sidebarBreakpoint
  const resizeEnabled = !sidebarCollapsed && sidebarDocked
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
  const documentGroup = editing ? editing.draft.group_id : note?.group_id
  const documentGroupName = documentGroup
    ? groups.find(item => item.id === documentGroup)?.name ?? t('notes.missingGroup')
    : t('notes.ungrouped')
  const refresh = () => setEpoch(value => value + 1)
  const startEditing = useCallback((state: NoteEditState, saveAsCopy = false) => {
    setEditing({...state, key: ++editorSequence.current})
    setConflict(saveAsCopy)
    setError(saveAsCopy ? t('notes.conflict') : '')
  }, [t])
  const applyIntent = useCallback((intent: NoteLibraryIntent) => {
    const incoming = intent.editor
    if (incoming?.settle?.(true) === false) {
      void message.warning(t('notes.workbench.draftChanged'))
      return
    }
    setTarget(intent.target)
    setGroup('')
    setQuery('')
    setTag('')
    if (incoming) {
      const {original, draft, dirty, saveAsCopy} = incoming
      setId(original?.id ?? '')
      startEditing({original, draft, dirty}, saveAsCopy)
      setSidebarDrawerOpen(false)
    } else if (!editing) {
      setId('')
      if (sidebarInDrawer) setSidebarDrawerOpen(true)
    }
  }, [editing, message, sidebarInDrawer, startEditing, t])
  useEffect(() => {
    if (sidebarDocked) setSidebarDrawerOpen(false)
  }, [sidebarDocked])
  useEffect(() => {
    onBusyChange?.(busy)
    return () => onBusyChange?.(false)
  }, [busy, onBusyChange])
  useEffect(() => {
    if (!resourceIntent) {
      handledResourceIntent.current = undefined
      return
    }
    if (handledResourceIntent.current === resourceIntent || busy) return
    handledResourceIntent.current = resourceIntent
    if (resourceIntent.editor && editing?.dirty) {
      setEditConfirmation(resourceIntent)
    } else {
      setEditConfirmation(undefined)
      applyIntent(resourceIntent)
    }
  }, [resourceIntent, busy, editing, applyIntent])
  useEffect(() => () => discardDialog.current?.destroy(), [])

  function leaveEditor(action: () => void) {
    if (busy) return
    const proceed = () => { setEditing(undefined); setConflict(false); setError(''); action() }
    if (editing?.dirty) {
      discardDialog.current?.destroy()
      discardDialog.current = modal.confirm({
        title: t('notes.discard'), okText: t('notes.discardAction'), cancelText: t('notes.cancel'), onOk: proceed,
      })
    }
    else proceed()
  }
  function begin(value?: Note) {
    startEditing(createNoteEdit(value, {
      group_id: group === ungroupedNoteScope ? '' : group,
      references: resource ? [{kind: resource.kind, id: resource.id}] : [],
    }))
  }
  function changeDraft(patch: Partial<NoteDraft>) {
    setEditing(current => current && {...current, draft: {...current.draft, ...patch}, dirty: true})
  }
  async function save(copy = false) {
    if (!editing || busy) return
    setOperation('save')
    try {
      const saved = await api.save(editing.draft, copy ? undefined : editing.original)
      setEditing(undefined); setId(saved.id); setError(''); setConflict(false); refresh()
    } catch (reason) {
      setConflict(copy || (Boolean(editing.original) && reason instanceof TermousApiError && [404, 409, 410].includes(reason.status)))
      setError(String(reason))
    } finally { setOperation(undefined) }
  }
  async function remove(value: Note) {
    if (busy) return
    setOperation('delete')
    try {
      await api.remove(value.id, value.revision)
      recent.remove(value.id)
      setId('')
    }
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
  const toggleSidebar = () => {
    if (sidebarInDrawer) setSidebarDrawerOpen(open => !open)
    else setSidebarCollapsed(collapsed => !collapsed)
  }
  const create = () => leaveEditor(() => {
    begin()
    closeSidebarDrawer()
  })
  const selectNote = (next: string) => leaveEditor(() => {
    setId(next)
    closeSidebarDrawer()
  })
  const readingError = editing ? undefined : detail?.error
  const documentTitle = editing
    ? editing.draft.title.trim() || t(editing.original ? 'notes.editing' : 'notes.new')
    : note?.title ?? (id ? t('notes.reading') : undefined)
  const documentActions = editing ? <>
    <Button size="small" type="text" disabled={busy} onClick={() => leaveEditor(() => {})}>{t('notes.cancel')}</Button>
    <Button size="small" type="primary" loading={operation === 'save'} disabled={busy || !editing.draft.title.trim()}
      icon={<Check size={15} aria-hidden="true" />} onClick={() => void save(conflict)}>{t(conflict ? 'notes.saveCopy' : 'notes.save')}</Button>
  </> : note && <Button size="small" icon={<Pencil size={14} aria-hidden="true" />} disabled={busy}
    onClick={() => begin(note)}>{t('notes.edit')}</Button>
  const documentDetails = editing ? <NoteProperties draft={editing.draft} groups={groups} resources={resources} busy={busy} change={changeDraft} />
    : note && <NoteReferences key={note.id} layout="panel" references={note.references} resources={resources} />
  const detailActions = !editing && note && <Popconfirm key={note.id} title={t('notes.deleteNote')}
    placement="topLeft" okText={t('notes.remove')} cancelText={t('notes.cancel')} okButtonProps={{danger: true}}
    onConfirm={() => remove(note)}>
    <Button type="text" size="small" disabled={busy} danger icon={<Trash2 size={15} aria-hidden="true" />}>{t('notes.removeNote')}</Button>
  </Popconfirm>
  const feedback = (editing ? error : readingError) ? <Alert showIcon type={readingError && note ? 'warning' : 'error'}
    title={editing && conflict ? t('notes.conflict') : error || readingError}
    action={readingError ? <Button size="small" type="text" onClick={refresh}>{t('notes.retry')}</Button> : undefined} /> : undefined
  const pendingEdit = editConfirmation === resourceIntent ? editConfirmation : undefined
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
      selectNote={selectNote}
      create={create} refresh={refresh} manageGroups={() => setGroupDialog(true)} />
  )

  return (
    <section aria-label={t('notes.title')} className={styles.frame}>
      <div ref={libraryRef} className={styles.library} data-sidebar-collapsed={sidebarCollapsed || undefined}
        data-sidebar-overlay={sidebarInDrawer || undefined}>
        <Tooltip title={sidebarLabel} placement="bottomLeft">
          <PanelToggleButton aria-label={sidebarLabel} className={styles['sidebar-toggle']} side="left" expanded={sidebarExpanded}
            aria-controls={sidebarInDrawer ? drawerVisible ? drawerSidebarId : undefined : sidebarId}
            onClick={toggleSidebar} />
        </Tooltip>
        {!sidebarInDrawer && <div className={styles['sidebar-slot']} inert={sidebarCollapsed} aria-hidden={sidebarCollapsed || undefined}>
          {renderSidebar(false)}
        </div>}
        {resizeEnabled && <SidebarResizeHandle controls={sidebarId} resize={sidebarResize} />}

        <NoteWorkspace editing={showEditor} busy={busy} dirty={editing?.dirty} title={documentTitle}
          groupName={note || editing ? documentGroupName : undefined} actions={documentActions}
          details={documentDetails} detailsActions={detailActions} feedback={feedback}
          documentKey={editing && !editing.original ? 'new-note' : id}
          onBack={reading ? () => leaveEditor(() => setId('')) : undefined}>
          {editing ? <NoteEditor key={editing.key} draft={editing.draft} isNew={!editing.original} resources={resources} busy={busy} change={changeDraft} /> : note ? (
            <NoteReader key={note.id} variant="library" note={note} verify={detail.verify}
              terminalTargets={terminal?.targets(note)} capture={terminal?.capture}
              insert={terminal && ((text, sessionId, binding) => terminal.insert(note, text, sessionId, binding))} />
          ) : id ? (
            !readingError && <div className={workspaceStyles.skeleton} aria-busy="true"><Skeleton active paragraph={{rows: 5}} /></div>
          ) : (
            <NoteLibraryHome recent={recent.items} groups={groups} emptyLibrary={emptyLibrary}
              busy={busy} create={create} openNote={selectNote} openSidebar={!sidebarExpanded ? toggleSidebar : undefined} />
          )}
        </NoteWorkspace>
      </div>
      <Drawer placement="left" size="min(320px, 100vw)" open={drawerVisible}
        aria-label={t('notes.sidebar')} className={styles.drawer} closable={false} destroyOnHidden onClose={closeSidebarDrawer}>
        {renderSidebar(true)}
      </Drawer>
      {groupDialog && <NoteGroupsDialog api={api} groups={groups} close={() => setGroupDialog(false)}
        changed={removed => { if (removed === group) setGroup(''); refresh() }} />}
      {pendingEdit && <ConfirmDialog open={!busy} title={t('notes.discard')} description={t('notes.workbench.replaceDraft')}
        danger confirmLabel={t('notes.workbench.continueEditing')} cancelLabel={t('notes.cancel')}
        onCancel={() => { setEditConfirmation(undefined); pendingEdit.editor?.settle?.(false) }}
        onConfirm={() => { setEditConfirmation(undefined); applyIntent(pendingEdit) }} />}
    </section>
  )
}
