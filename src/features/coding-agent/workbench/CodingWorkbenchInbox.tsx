import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Segmented, Spin } from 'antd'
import { ClipboardList, LoaderCircle, Pin, Plus, RotateCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import type { InboxCard, InboxGateway, InboxOperation, InboxSnapshot, InboxTarget, InboxTaskDraft } from '#common/coding-workbench'
import { WorkbenchCompose } from './WorkbenchCompose'
import { InboxDecisionCard } from './InboxDecisionCard'
import { creationTarget, groupId } from './projectGroups'
import { inboxCatalog, inboxGrantKey, inboxSessions } from './inboxCatalog'
import list from '../ui/sessions/CodingAgentSessions.module.scss'
import styles from './Workbench.module.scss'

export function CodingWorkbenchInbox({ gateway, generation, snapshot, readError, refresh, target, drafts }: {
  gateway: InboxGateway; generation: string; snapshot?: InboxSnapshot; readError?: string; refresh: () => void
  target?: InboxTarget; drafts?: Map<string, InboxTaskDraft>
}) {
  const zh = useTranslation().i18n.language.startsWith('zh')
  const [projectKey, setProjectKey] = useState('')
  const [directoryGrant, setDirectoryGrant] = useState('')
  const [session, setSession] = useState('')
  const [tab, setTab] = useState('pending')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState('')
  const { groups, owners, cardsByGroup, receipts } = useMemo(() => inboxCatalog(snapshot), [snapshot])
  const group = groups.find(g => g.id === projectKey) ?? groups[0]
  const { available, target: project } = creationTarget(group?.entries ?? [], directoryGrant)
  const projectId = (p: NonNullable<typeof project>) => inboxGrantKey(p.host, p.grant_id)
  const routed = useRef<InboxTarget>(undefined)
  useEffect(() => {
    if (!target || routed.current === target) return
    const owner = owners.get(inboxGrantKey(target.host, target.grant))
    if (!owner) return
    routed.current = target
    setProjectKey(groupId(owner)); setSession(target.session); setDirectoryGrant(''); setTab('sessions'); setCreating(false)
  }, [target, owners])
  const cards = group && cardsByGroup.get(group.id)
  const sessions = useMemo(() => inboxSessions(group?.entries ?? [], cards ?? []), [group, cards])
  const current = sessions.has(session) ? session : sessions.keys().next().value
  const pending = cards?.filter(c => c.status === 'pending') ?? []
  const visible = tab === 'pending' ? pending : cards?.filter(c => c.session === current) ?? []
  function openTask() {
    if (!available.length) return
    if (project && drafts && !drafts.has(projectId(project))) drafts.set(projectId(project), { text: '', plan: false })
    setCreating(value => !value)
  }
  function pickDirectory(grant: string) {
    const entry = available.find(p => p.grant_id === grant)
    if (entry && drafts && !drafts.has(projectId(entry))) drafts.set(projectId(entry), { text: '', plan: false })
    setDirectoryGrant(grant)
  }
  function report(e: unknown) { setError(e instanceof Error ? e.message : String(e)) }
  async function cancel(op: InboxOperation) {
    setCancelling(op.operation_id)
    try { await gateway.submit(generation, op.host, op.operation_id, 'cancel'); refresh() }
    catch (e) { report(e) }
    finally { setCancelling('') }
  }
  function cardView(card: InboxCard) {
    return <InboxDecisionCard key={JSON.stringify([card.host, card.grant, card.session, card.generation, card.turn, card.item, card.kind, card.digest, card.questions])}
      card={card} zh={zh} operations={snapshot?.operations ?? []} send={async (id, command) => {
        await gateway.submit(generation, card.host, id, 'decision', command)
        refresh()
      }} />
  }
  return <section className={styles.workspace}>
    <header className={styles.toolbar}><ClipboardList size={17} /><strong>{zh ? '编程工作台' : 'Coding workbench'}</strong>
      <SelectControl aria-label={zh ? '共享项目' : 'Shared project'} value={group?.id}
        options={groups.map(g => ({ value: g.id, label: g.name + ' · ' + g.entries[0].engine_id + ' · ' + g.entries[0].host }))}
        onChange={key => { setProjectKey(key); setDirectoryGrant(''); setSession(''); setCreating(false); setError('') }} />
      {!!available.length && <Button size="small" icon={<Plus size={15} />} onClick={openTask}>{zh ? '新任务' : 'New task'}</Button>}
      <Button type="text" aria-label={zh ? '刷新' : 'Refresh'} icon={<RotateCw size={15} />} onClick={refresh} /></header>
    {(error || readError) && <Alert type="warning" title={error || readError} />}
    {creating && available.length > 1 && <div className={styles.toolbar}><SelectControl aria-label={zh ? '工作目录' : 'Working directory'} placeholder={zh ? '选择工作目录' : 'Choose working directory'}
      value={project?.grant_id} onChange={pickDirectory} options={available.map(p => ({ value: p.grant_id, label: p.directory }))} /></div>}
    {creating && project?.execute && <WorkbenchCompose key={projectId(project)} draftMemory={drafts?.get(projectId(project))} allowPlan={project.supports_plan === true} placeholder={zh ? '描述要交给主机的任务…' : 'Describe the task for the host…'} onError={setError}
      onSubmit={async (text, plan, id) => {
        await gateway.submit(generation, project.host, id, 'task', {
          grant: project.grant_id, engine: project.engine_id, source: project.source_id,
          generation: project.generation, action: plan ? 'plan' : 'start', text
        })
        setCreating(false); setTab('operations'); refresh()
      }} />}
    {snapshot && <div className={styles.toolbar}><Segmented value={tab} onChange={setTab} options={[
      { value: 'pending', label: (zh ? '待处理' : 'Pending') + (pending.length ? ' · ' + pending.length : '') },
      { value: 'sessions', label: zh ? '会话' : 'Sessions' }, { value: 'operations', label: zh ? '投递记录' : 'Deliveries' }]} />
      {tab === 'sessions' && sessions.size > 0 && <SelectControl aria-label={zh ? '会话' : 'Session'} value={current}
        options={Array.from(sessions.values(), item => ({
          value: item.id, label: <span className={styles['session-option']}>
            {!!item.pinned_at && <Pin size={12} aria-label={zh ? '已固定' : 'Pinned'} />}
            <span>{item.title || item.id}</span>
            {['active', 'inProgress'].includes(item.status ?? '') && <LoaderCircle size={12} className={list.active} aria-label={zh ? '进行中' : 'In progress'} />}
          </span>
        }))} onChange={setSession} />}</div>}
    {!snapshot ? !readError && <div className={styles.empty}><Spin /></div>
      : tab === 'operations' ? <div className={styles.inbox}><div className={styles.cards}>
        {snapshot.operations.map(op => {
          const owner = op.session && receipts.get(JSON.stringify([op.host, op.session]))
          return <div className={styles.receipt} key={JSON.stringify([op.host, op.operation_id])}>
            <strong>{op.session || op.operation_id}</strong><small>{op.host}</small><span>{statusLabel(op.state, zh)}{op.code && ' · ' + op.code}</span>
            {owner && <Button size="small" type="text" onClick={() => {
              setProjectKey(groupId(owner)); setDirectoryGrant(''); setSession(op.session!); setTab('sessions'); setCreating(false)
            }}>{zh ? '打开会话' : 'Open session'}</Button>}
            {op.kind === 'task' && op.state === 'waiting' && <Button size="small" disabled={!!cancelling} loading={cancelling === op.operation_id}
              onClick={() => void cancel(op)}>{zh ? '取消任务' : 'Cancel task'}</Button>}</div>
        })}
        {!snapshot.operations.length && <div className={styles.empty}>{zh ? '暂无投递记录' : 'No deliveries'}</div>}</div></div>
        : visible.length ? <div className={styles.inbox}><div className={styles.cards}>{visible.map(cardView)}</div></div>
          : <div className={styles.empty}>{!group ? (zh ? '暂无共享项目' : 'No shared projects') : tab === 'pending' ? (zh ? '暂无待处理事项' : 'No pending decisions') : current ? (zh ? '此会话暂无同步消息' : 'No synced messages for this session') : (zh ? '暂无会话' : 'No sessions')}</div>}
  </section>
}

function statusLabel(state: string, zh: boolean) {
  const labels: Record<string, string> = {
    sending: '投递中', waiting: '等待主机', claimed: '主机已接收', completed: '已完成',
    cancelled: '已取消', expired: '已过期', failed: '失败', uncertain: '结果待核对'
  }
  return zh ? labels[state] || state : state
}
