import { useContext, useEffect, useId, useMemo, useState } from 'react'
import { App, Button, Empty, Input, Modal, Switch } from 'antd'
import { Archive, FolderInput, FolderPlus, LoaderCircle, Pin, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSession } from '#common/coding-agent'
import type { CodingAgentDirectoryEntry, CodingAgentProject } from '#common/coding-workspace'
import { DisclosureIcon, FeedbackMessage, modalSurfaceStyles, SelectControl } from '#shared/ui'
import type { CodingAgentDirectoryState } from '../../model/useCodingAgentDirectory'
import { useCodingAgentSessionDrag } from '../../model/useCodingAgentSessionDrag'
import { useCodingAgentProjectDrag } from '../../model/useCodingAgentProjectDrag'
import { CodingAgentHost } from '../hostControls'
import { CodingAgentProjectDialog } from './CodingAgentProjectDialog'
import { CodingAgentProjectHeading } from './CodingAgentProjectHeading'
import { CodingAgentSessionRow } from './CodingAgentSessionRow'
import styles from './CodingAgentDirectory.module.scss'
import listStyles from './CodingAgentSessions.module.scss'

export function CodingAgentDirectorySidebar({ directory, source, engine, sessions, pending, selected, query, archived, connected, showSearch = true, select, search, setArchived, create, rename, properties, archive, deleteAction }: {
  directory: CodingAgentDirectoryState; source: string; engine?: string; sessions: CodingAgentSession[]; pending: Set<string>; selected: string; query: string; archived: boolean; connected: boolean; showSearch?: boolean
  select: (id: string, summary: CodingAgentSession, continueOnSelect: boolean) => void; search: (value: string) => void; setArchived: (value: boolean) => void; create: (project?: CodingAgentProject) => void
  rename: (session: CodingAgentSession) => void; properties: (session: CodingAgentSession) => void; archive: (session: CodingAgentSession) => void
  deleteAction?: (session: CodingAgentSession) => (() => void) | undefined
}) {
  const { t, i18n } = useTranslation(), [modal, holder] = Modal.useModal(), [draft, setDraft] = useState(query)
  const host = useContext(CodingAgentHost)
  const manage = !host || directory.state.projects.some(p => host.manageProject(p.id))
  const archivedId = useId(), dragHintId = useId(), projectHintId = useId(), { message } = App.useApp()
  const drag = useCodingAgentSessionDrag({ source: source ? JSON.stringify([engine, source]) : '', connected, query, archived, directory, moved: name => { void message.success(t('codingAgent.sessionMoved', { name: name || t('codingAgent.otherSessions') })) } })
  const sort = useCodingAgentProjectDrag(directory, JSON.stringify([engine, source, connected, query, archived]), !!drag.dragging || !!drag.moving || !!query || !manage)
  const [projectEditor, setProjectEditor] = useState<{ project?: CodingAgentProject }>(), [move, setMove] = useState<{ entry: CodingAgentDirectoryEntry }>(), [moveTarget, setMoveTarget] = useState('')
  const formatter = useMemo(() => new Intl.DateTimeFormat(i18n.language || undefined, { month: 'short', day: 'numeric' }), [i18n.language])
  useEffect(() => { setDraft(query) }, [query])
  useEffect(() => { setMove(undefined); setProjectEditor(undefined) }, [engine, source])
  const runtime = new Map(sessions.map(session => [session.id, session]))
  async function submitMove() {
    if (!move) return
    try { await directory.organize(move.entry.session.id, { project_id: moveTarget }); setMove(current => current === move ? undefined : current) }
    catch { /* 组织层已保留错误，弹窗保留当前选择以便重试。 */ }
  }
  function removeProject(project: CodingAgentProject) { modal.confirm({ rootClassName: modalSurfaceStyles.root, title: t('codingAgent.deleteProject'), content: t('codingAgent.confirmDeleteProject'), okText: t('codingAgent.delete'), cancelText: t('codingAgent.cancel'), okButtonProps: { danger: true }, onOk: () => directory.deleteProject(project) }) }
  function rows(group: string) {
    const window = directory.window(group)
    return <div className={styles['group-items']} aria-busy={window?.loading || undefined}>
      {!window && connected && source && <Button type="text" block size="small" className={listStyles['load-more']} onClick={() => void directory.load(group)}>{t('codingAgent.loadSessions')}</Button>}
      {window?.items.map(entry => {
        const live = connected ? runtime.get(entry.session.id) : undefined
        const canOrganize = !host || host.manageProject(entry.organization?.project_id)
        const session = live ? { ...entry.session, status: live.status, loaded: live.loaded, input_allowed: live.input_allowed, turn_id: live.turn_id } : { ...entry.session, status: connected ? entry.session.status : 'notLoaded', loaded: connected && entry.session.loaded }
        return <CodingAgentSessionRow key={session.id} session={session} organization={entry.organization} selected={session.id === selected} formatter={formatter}
          drag={{ active: drag.dragging === session.id, disabled: !canOrganize || directory.busy || !!drag.moving || !!sort.dragging, descriptionId: dragHintId, start: event => drag.start(event, entry), end: drag.end }}
          pending={pending.has(session.id)} unavailable={entry.error} projectName={query ? directory.state.projects.find(p => p.id === entry.organization?.project_id)?.name : undefined}
          select={() => select(session.id, session, !archived && entry.availability === 'available' && !!entry.organization?.project_id)} rename={() => rename(session)} properties={() => properties(session)} renameDisabled={!connected || !!host && !host.permits(session.id, 'rename')}
          deleteSession={deleteAction?.(session)}
          pin={!canOrganize ? undefined : () => { void directory.organize(session.id, { pinned: !entry.organization?.pinned_at }).catch(() => undefined) }}
          move={!canOrganize ? undefined : () => { directory.setError(''); setMove({ entry }); setMoveTarget(entry.organization?.project_id ?? '') }} archive={connected && !archived && (!host || host.permits(session.id, 'archive')) ? () => archive(session) : undefined} />
      })}
      {window?.error && <FeedbackMessage id={`session-list:${group}`} type="error" title={t('codingAgent.diagnostic.operations.sessions')}
        description={window.error} action={<Button size="small" disabled={window.loading} onClick={() => void directory.load(group, false, true)}>{t('codingAgent.diagnostic.retryRead')}</Button>} />}
      {window?.loading && !window.items.length && <span role="status" className={listStyles['list-loading']}><LoaderCircle size={13} className={listStyles.active} aria-hidden="true" />{t('codingAgent.loading')}</span>}
      {window && !window.loading && !window.items.length && !window.error && <span className={styles['group-notice']}>{t('codingAgent.noSessions')}</span>}
      {window?.next && <Button type="text" block size="small" className={listStyles['load-more']} loading={window.loading && { delay: 200 }} onClick={() => void directory.load(group, true)}>{t('codingAgent.more')}</Button>}
    </div>
  }
  function group(id: string, title: string, project?: CodingAgentProject, dropOnly = false) {
    const expanded = directory.expanded.has(id)
    const target = drag.target === id, moving = drag.moving === id
    return <section key={id} className={styles.group} data-drop-state={moving ? 'moving' : target ? 'target' : undefined} aria-busy={moving || undefined}
      onDragOver={event => drag.over(event, id)} onDragLeave={event => drag.leave(event, id)} onDrop={event => void drag.drop(event, id)}>
      {project ? <CodingAgentProjectHeading key={`${engine}:${source}:${archived}`} project={project} directory={directory} expanded={expanded} toggle={() => directory.toggle(id)} create={() => create(project)} edit={() => setProjectEditor({ project })} remove={() => removeProject(project)} sort={sort} draggingSession={!!drag.dragging || !!drag.moving} movingSession={moving} hintId={projectHintId} dropOnly={dropOnly} /> : <div className={styles['group-heading']}>
        <button type="button" aria-expanded={dropOnly ? undefined : expanded} onClick={() => { if (!dropOnly) directory.toggle(id) }}>{!dropOnly && <DisclosureIcon expanded={expanded} />}{id === 'pinned' && <Pin size={12} />}<span>{title}</span></button>
        {moving ? <span className={styles['drop-hint']} role="status"><LoaderCircle size={13} className={listStyles.active} aria-hidden="true" />{t('codingAgent.movingSession')}</span>
          : target && <span className={styles['drop-hint']} aria-hidden="true"><FolderInput size={13} />{t('codingAgent.dropSessionHere')}</span>}
      </div>}
      {expanded && !dropOnly && rows(id)}
    </section>
  }
  return <div className={listStyles.list}>
    <span id={dragHintId} className={listStyles['visually-hidden']}>{t('codingAgent.dragSessionHint')}</span>
    <span id={projectHintId} className={listStyles['visually-hidden']}>{t('codingAgent.dragProjectHint')}</span>
    {holder}<div className={listStyles.heading}><strong>{t('codingAgent.history')}</strong><div>
      {(!host || host.full) && <Button type="text" size="small" aria-label={t('codingAgent.newProject')} icon={<FolderPlus size={16} />} onClick={() => setProjectEditor({})} />}
      <Button type="text" size="small" aria-label={t('codingAgent.newSession')} disabled={!connected || host?.create === false} icon={<Plus size={17} />} onClick={() => create()} />
    </div></div>
    {showSearch && <Input.Search value={draft} onChange={event => setDraft(event.target.value)} onSearch={search} allowClear aria-label={t('codingAgent.search')} placeholder={t('codingAgent.search')} className={listStyles.search} />}
    <div className={listStyles.archive}><Archive size={13} /><label htmlFor={archivedId}>{t('codingAgent.archived')}</label><Switch id={archivedId} size="small" checked={archived} onChange={setArchived} /></div>
    {directory.error && <FeedbackMessage type="error" title={t('codingAgent.diagnostic.operations.command')} description={directory.error} onClose={() => directory.setError('')} />}
    <div className={listStyles.sessions} onDragOver={event => { drag.overSurface(event); sort.overSurface(event) }} onDrop={event => { drag.dropSurface(event); sort.dropSurface(event) }}>
      {!source && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.connectToBrowse')} />}
      {query ? <>{(drag.dragging || drag.moving) && <div className={styles['search-drop-targets']}>{directory.state.projects.map(project => group(`project:${project.id}`, project.name, project, true))}{group('other', t('codingAgent.otherSessions'), undefined, true)}</div>}{rows('search')}</> : <>{source && group('pinned', t('codingAgent.pinned'))}{directory.state.projects.map(project => group(`project:${project.id}`, project.name, project))}{source && group('other', t('codingAgent.otherSessions'))}</>}
    </div>
    {projectEditor && <CodingAgentProjectDialog project={projectEditor.project} close={() => setProjectEditor(undefined)} save={async value => { const saved = await directory.saveProject(projectEditor.project, value); if (!projectEditor.project) { const created = saved.projects.find(p => !directory.state.projects.some(old => old.id === p.id)); if (created) directory.toggle(`project:${created.id}`) } }} />}
    {move && <Modal open centered title={t('codingAgent.moveToProject')} rootClassName={modalSurfaceStyles.root} onCancel={() => { if (!directory.busy) setMove(undefined) }} closable={!directory.busy} cancelButtonProps={{ disabled: directory.busy }} confirmLoading={directory.busy} okText={t('codingAgent.save')} cancelText={t('codingAgent.cancel')} onOk={() => void submitMove()}>
      <SelectControl aria-label={t('codingAgent.project')} className={styles['project-select']} value={moveTarget} onChange={setMoveTarget} options={[...(!host || host.full ? [{ value: '', label: t('codingAgent.otherSessions') }] : []), ...directory.state.projects.filter(p => !host || host.manageProject(p.id)).map(project => ({ value: project.id, label: project.name }))]} />
    </Modal>}
  </div>
}
