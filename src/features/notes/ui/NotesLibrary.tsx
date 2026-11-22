import { Alert, App, Button, Input, Popconfirm, Select, Spin } from 'antd'
import { BookOpen, ChevronLeft, FileText, FolderClosed, FolderCog, NotebookPen, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ForwardInstance } from '#entities/forward'
import { noteResourceKey, type Note, type NoteDraft, type NoteFilter, type NoteGateway, type NoteInputBinding, type NoteReference, type NoteResource } from '#entities/note'
import { TermousApiError } from '#shared/api'
import { useNoteDetail, useNoteGroups, useNoteList } from '../model/useNoteLibrary'
import { NoteEditor } from './NoteEditor'
import { NoteGroupsDialog } from './NoteGroupsDialog'
import { NoteReader } from './NoteReader'
import styles from './Notes.module.scss'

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
  const [busy, setBusy] = useState(false)
  const [groupDialog, setGroupDialog] = useState(false)
  const resource = resources.find(item => noteResourceKey(item) === resourceKey)
  const q = useDeferredValue(query.trim())
  const tagQuery = useDeferredValue(tag.trim())
  const { groups, error: groupError } = useNoteGroups(api, epoch + syncEpoch)
  const group = selectedGroup === '~ungrouped' || groups.some(item => item.id === selectedGroup) ? selectedGroup : ''
  const filter = useMemo<NoteFilter>(() => ({
    q, group_id: group, tag: tagQuery, kind: target?.kind, resource_id: target?.id, host_id: resource?.hostId,
  }), [q, group, tagQuery, target?.kind, target?.id, resource?.hostId])
  const list = useNoteList(api, filter, epoch + syncEpoch)
  const detail = useNoteDetail(api, id, epoch + syncEpoch)
  const note = detail?.note
  const refresh = () => setEpoch(value => value + 1)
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
    const draft = {title: value?.title ?? '', body: value?.body ?? '', group_id: value?.group_id ?? (group === '~ungrouped' ? '' : group),
      tags: value?.tags ?? [], references: value?.references ?? (resource ? [{kind: resource.kind, id: resource.id}] : [])}
    setEditing({original: value && {id: value.id, revision: value.revision}, draft, dirty: false})
    setError(''); setConflict(false)
  }
  async function save(copy = false) {
    if (!editing || busy) return
    setBusy(true)
    try {
      const saved = await api.save(editing.draft, copy ? undefined : editing.original)
      setEditing(undefined); setId(saved.id); setError(''); setConflict(false); refresh()
    } catch (reason) {
      setConflict(reason instanceof TermousApiError && [404, 409].includes(reason.status))
      setError(String(reason))
    } finally { setBusy(false) }
  }
  async function remove(value: Note) {
    setBusy(true)
    try { await api.remove(value.id, value.revision); setId('') }
    catch (reason) { void message.error(String(reason)) }
    finally { setBusy(false); refresh() }
  }
  const groupOptions = [{id: '', name: t('notes.all')}, {id: '~ungrouped', name: t('notes.ungrouped')}, ...groups]
  return <section aria-label={t('notes.title')} className={styles.library} data-reading={Boolean(editing || id)}>
    <aside className={styles.folders}>
      <div className={styles.heading}><NotebookPen size={19} /><h2>{t('notes.title')}</h2></div>
      <div className={styles['group-header']}><strong>{t('notes.group')}</strong><Button type="text" size="small" aria-label={t('notes.manage')} icon={<FolderCog size={15} />} onClick={() => setGroupDialog(true)} /></div>
      {groupOptions.map(item => <button key={item.id} type="button" className={styles.row} aria-pressed={item.id === group} onClick={() => {setGroup(item.id); if (!editing) setId('')}}>
        {item.id ? <FolderClosed size={15} /> : <BookOpen size={15} />}<span>{item.name}</span></button>)}
    </aside>
    <section className={styles.index}>
      <header className={styles['group-header']}><h3>{groupOptions.find(item => item.id === group)?.name || t('notes.all')}</h3>
        <div className={styles.actions}><Button size="small" type="text" aria-label={t('notes.refresh')} icon={<RefreshCw size={14} />} onClick={refresh} />
          <Button size="small" type="primary" aria-label={t('notes.new')} title={t('notes.new')} icon={<Plus size={16} />} onClick={() => leaveEditor(() => begin())} /></div></header>
      <div className={styles['mobile-group']}><Select value={group} onChange={setGroup} options={groupOptions.map(item => ({value: item.id, label: item.name}))} /><Button type="text" aria-label={t('notes.manage')} icon={<FolderCog size={15} />} onClick={() => setGroupDialog(true)} /></div>
      <Input allowClear prefix={<Search size={15} />} aria-label={t('notes.search')} placeholder={t('notes.search')} value={query} onChange={e => setQuery(e.target.value)} />
      <div className={styles.filters}>
        <Input allowClear value={tag} aria-label={t('notes.tagFilter')} placeholder={t('notes.tagFilter')} onChange={e => setTag(e.target.value)} />
        <Select value={resourceKey} allowClear showSearch={{optionFilterProp: 'label'}} aria-label={t('notes.resources')} placeholder={t('notes.resources')}
          options={[...(target && !resource ? [{value: resourceKey!, label: t('notes.missing')}] : []),
            ...resources.map(item => ({value: noteResourceKey(item), label: `${t(`notes.${item.kind}`)} · ${item.label}`}))]}
          onChange={key => setTarget(resources.find(item => noteResourceKey(item) === key))} />
      </div>
      {(groupError || list.error) && <Alert type="error" title={groupError || list.error} />}
      <div className={styles.entries}>{list.items.map(item =>
        <button key={item.id} className={styles['list-item']} aria-pressed={id === item.id && !editing} onClick={() => leaveEditor(() => setId(item.id))}>
          <FileText size={16} /><span><strong>{item.title}</strong><small>{item.tags?.length ? item.tags.map(label => `#${label}`).join('  ') : new Date(item.updated_at).toLocaleDateString()}</small></span>
        </button>)}
        {list.loading && <Spin size="small" />}
        {!list.loading && !list.items.length && !list.error && <p className={styles.muted}>{t('notes.empty')}</p>}
        {list.next !== undefined && <Button disabled={list.loading} onClick={() => void list.load(list.next)}>{t('notes.loadMore')}</Button>}
      </div>
    </section>
    <section className={styles.detail}>
      {!editing && note && detail?.error && <Alert type="warning" title={detail.error} />}
      {(editing || id) && <Button className={styles.back} size="small" type="text" icon={<ChevronLeft size={14} />} onClick={() => leaveEditor(() => setId(''))}>{t('notes.back')}</Button>}
      {editing ? <NoteEditor draft={editing.draft} groups={groups} resources={resources} busy={busy} error={error} conflict={conflict}
        change={draft => setEditing({...editing, draft, dirty: true})} save={copy => void save(copy)} cancel={() => leaveEditor(() => {})} /> :
        note ? <><div className={styles['detail-actions']}>
          <Button size="small" icon={<Pencil size={14} />} disabled={busy} onClick={() => begin(note)}>{t('notes.edit')}</Button>
          <Popconfirm title={t('notes.deleteNote')} onConfirm={() => remove(note)}><Button size="small" type="text" disabled={busy} danger aria-label={t('notes.remove')} icon={<Trash2 size={15} />} /></Popconfirm>
        </div><NoteReader key={note.id} note={note} resources={resources} forwards={forwards}
          verify={detail.verify}
          terminalTargets={terminal?.targets(note)} capture={terminal?.capture} insert={terminal && ((text, sessionId, binding) => terminal.insert(note, text, sessionId, binding))} /></> :
        detail?.error ? <Alert type="error" title={detail.error} /> : id ? <Spin /> : <div className={styles.empty}><BookOpen size={32} strokeWidth={1.25} /><p>{t('notes.select')}</p></div>}
    </section>
    {groupDialog && <NoteGroupsDialog api={api} groups={groups} close={() => setGroupDialog(false)} changed={removed => { if (removed === group) setGroup(''); refresh() }} />}
  </section>
}
