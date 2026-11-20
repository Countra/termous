import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { Code2, LoaderCircle, MessageSquare, Plus, RotateCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { isTransientRemoteReadError, type RemoteClient } from '#entities/remote-control'
import { decodeCodingAgentOperation } from '#common/coding-agent'
import { PanelToggleButton, SelectControl } from '#shared/ui'
import { sharedProjects, type SharedProject } from '#common/coding-workbench'
import { useWorkbenchRead } from './useWorkbenchRead'
import { WorkbenchCompose } from './WorkbenchCompose'
import { ManagedCodingWorkspace } from './management/ManagedCodingWorkspace'
import { RemoteCodingSession } from './RemoteCodingSession'
import { creationTarget, groupProjects, type ProjectGroup } from './projectGroups'
import { useProjectSessionList } from './useProjectSessionList'
import styles from './Workbench.module.scss'
import list from '../ui/sessions/CodingAgentSessions.module.scss'
import { codingAgentEnginePresentation } from '../ui/engines/enginePresentation'

type SessionSelection = { id: string; grant: string; generation: string }
const canStart = (entry: SharedProject) => entry.execute && (!!entry.generation || entry.auto_connect === true)

export function RemoteCodingWorkspace({ client, accountScope }: { client: RemoteClient; accountScope?: string }) {
  return client.connection.capabilities?.includes('coding_management_v1') ? <ManagedCodingWorkspace client={client} accountScope={accountScope} /> : <SharedCodingWorkspace client={client} />
}

function SharedCodingWorkspace({ client }: { client: RemoteClient }) {
  const { i18n } = useTranslation(), zh = i18n.language.startsWith('zh')
  const load = useCallback(async (signal: AbortSignal) => sharedProjects(await client.coding({ action: Action.PROJECTS }, signal)), [client])
  const { value, error, refresh } = useWorkbenchRead(load, 10000, true, isTransientRemoteReadError)
  const [groupKey, setGroupKey] = useState('')
  const [selection, setSelection] = useState<SessionSelection & { group: string }>()
  const groups = groupProjects(value ?? [])
  const group = groups.find(entry => entry.id === groupKey) ?? groups[0]
  const presentation = group && codingAgentEnginePresentation(group.entries[0].engine_id)
  return <section className={styles.workspace}>
    <header className={styles.toolbar}>{presentation ? <presentation.Icon size={18} /> : <Code2 size={17} />}<strong>{presentation?.name || (zh ? '编程智能体' : 'Coding Agent')}</strong>
      <SelectControl aria-label={zh ? '共享项目' : 'Shared project'} value={group?.id} onChange={setGroupKey}
        options={groups.map(g => ({ value: g.id, label: g.name + ' · ' + g.entries[0].engine_id }))} />
      <Button type="text" aria-label={zh ? '刷新' : 'Refresh'} icon={<RotateCw size={15} />} onClick={refresh} /></header>
    {error && <Alert type="warning" title={error} />}
    {!value ? !error && <div className={styles.empty}><Spin /></div> : !group ? <div className={styles.empty}>{zh ? '暂无共享项目' : 'No shared projects'}</div> :
      !group.entries.some(entry => entry.generation || canStart(entry)) ? <div className={styles.empty}>{zh ? '主机引擎未连接' : 'Host engine disconnected'}</div> :
        <ProjectSessions key={JSON.stringify([group.id, group.entries.map(p => [p.grant_id, p.generation]).sort()])} client={client} group={group} zh={zh}
          session={selection?.group === group.id ? selection : undefined} onSelect={entry => setSelection(entry && { ...entry, group: group.id })}
          refreshProjects={refresh} />}
  </section>
}

function ProjectSessions({ client, group, zh, session, onSelect, refreshProjects }: {
  client: RemoteClient; group: ProjectGroup<SharedProject>; zh: boolean; session?: SessionSelection
  onSelect: (session?: SessionSelection) => void; refreshProjects: () => void
}) {
  const [directory, setDirectory] = useState('')
  const [creating, setCreating] = useState(false), [error, setError] = useState('')
  const result = useProjectSessionList(client, group.entries)
  const first = result.value?.items[0]
  const sessionProject = group.entries.find(entry => entry.grant_id === session?.grant)
  const selected = sessionProject && (!sessionProject.generation || sessionProject.generation === session?.generation)
    ? session : first && { id: first.session.id, grant: first.grant }
  const selectedProject = group.entries.find(p => p.grant_id === selected?.grant)
  const { available, target } = creationTarget(group.entries.filter(canStart), directory)
  const [listOpen, setListOpen] = useState(true)
  const selectedTitle = result.value?.items.find(entry => entry.session.id === selected?.id)?.session.title
  const failedDirectory = result.value?.failures.entries().next().value
  const loadError = failedDirectory && [group.entries.find(entry => entry.grant_id === failedDirectory[0])?.directory, failedDirectory[1].message].filter(Boolean).join(' · ')
  const selectedFailure = selected && result.value?.failures.get(selected.grant)
  useEffect(() => { setError('') }, [session])
  return <div className={styles.content}><div className={styles.toolbar}>
    <PanelToggleButton side="left" expanded={listOpen} aria-label={zh ? '会话列表' : 'Session list'} onClick={() => setListOpen(v => !v)} />
    <strong>{creating ? (zh ? '新建会话' : 'New session') : selectedTitle || group.name}</strong>
    {!!available.length && <Button type="text" aria-label={zh ? '新建会话' : 'New session'} icon={<Plus size={16} />} onClick={() => { setDirectory(''); setCreating(true); setError('') }} />}
  </div>{(error || result.error || loadError) && <Alert type="warning" title={error || result.error || loadError}
    action={<Button type="text" size="small" onClick={result.refresh}>{zh ? '刷新' : 'Refresh'}</Button>} />}
    <div className={styles.columns}>{listOpen && <nav className={styles.sidebar} aria-label={zh ? '会话' : 'Sessions'}>
      <div className={list.heading}><strong>{zh ? '会话' : 'Sessions'}</strong></div>
      {result.value?.items.map(({ session: item, grant }) => <div key={item.id} className={list.row} data-selected={!creating && item.id === selected?.id || undefined}>
        <button className={list.session} aria-current={!creating && item.id === selected?.id ? 'page' : undefined} onClick={() => {
          const owner = group.entries.find(entry => entry.grant_id === grant)
          if (!owner?.generation) return
          onSelect({ id: item.id, grant, generation: owner.generation }); setCreating(false)
          if (window.matchMedia('(max-width: 760px)').matches) setListOpen(false)
        }}>
          <MessageSquare size={14} className={list['session-icon']} /><span className={list.title}><strong>{item.title || item.preview || item.id}</strong></span>
          {['active', 'inProgress'].includes(item.status) && <LoaderCircle size={13} className={list.active} />}
        </button></div>)}
      {result.paged && <Button block type="text" size="small" onClick={() => { result.first(); onSelect() }}>{zh ? '最新' : 'Latest'}</Button>}
      {result.older && <Button block type="text" size="small" onClick={() => { result.more(); onSelect() }}>{zh ? '更早' : 'Older'}</Button>}
    </nav>}<div className={styles.content}>
        {creating ? <><div className={styles.empty}>{group.name}
          {available.length > 1 && <SelectControl aria-label={zh ? '工作目录' : 'Working directory'} placeholder={zh ? '选择工作目录' : 'Choose working directory'}
            value={target?.grant_id} onChange={setDirectory} options={available.map(p => ({ value: p.grant_id, label: p.directory }))} />}</div>
          {target && <WorkbenchCompose key={target.grant_id} allowPlan={target.supports_plan === true} placeholder={zh ? '描述任务…' : 'Describe the task…'} onError={setError}
            attachments={target.generation && client.connection.capabilities?.includes('coding_attachments_v1') ? { client, grantId: target.grant_id, generation: target.generation } : undefined}
            onSubmit={async (text, plan, operationId, attachmentIds) => {
              const op = decodeCodingAgentOperation(await client.coding({ action: Action.START, grantId: target.grant_id, generation: target.generation, text, planMode: plan, operationId, attachmentIds }))
              if (op.state !== 'completed' || !op.session_id) throw new Error(op.error || op.state)
              onSelect({ id: op.session_id, grant: target.grant_id, generation: op.generation })
              setCreating(false); result.first(); result.refresh(); refreshProjects()
            }} />}</> : selected && selectedProject?.generation && !result.error && (!selectedFailure || selectedFailure.retained) ? <RemoteCodingSession key={JSON.stringify([selected.grant, selected.id])} client={client} project={selectedProject} id={selected.id} zh={zh} /> :
          <div className={styles.empty}>{!result.value || selected && selectedProject && !selectedProject.generation ? <Spin /> :
            group.entries.some(entry => entry.generation) ? (zh ? '暂无会话' : 'No sessions') : (zh ? '主机引擎未连接' : 'Host engine disconnected')}</div>}</div></div></div>
}
