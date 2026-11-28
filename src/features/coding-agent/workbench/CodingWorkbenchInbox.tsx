import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Spin } from 'antd'
import { ArrowRight, MessageSquare, Pin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import type { InboxCard, InboxGateway, InboxOperation, InboxProject, InboxSnapshot, InboxTarget, InboxTaskDraft } from '#common/coding-workbench'
import { InboxDecisionCard, type DecisionSubmission } from './InboxDecisionCard'
import { InboxDeliveries } from './InboxDeliveries'
import { InboxEmptyState } from './InboxEmptyState'
import { InboxHeader } from './InboxHeader'
import { InboxProjectPicker, InboxProjects } from './InboxProjects'
import { InboxTabs, type InboxView } from './InboxTabs'
import { InboxTaskComposer } from './InboxTaskComposer'
import { groupId } from './projectGroups'
import { inboxCatalog, inboxGrantKey, inboxSessions } from './inboxCatalog'
import { useInboxDeviceNames, type InboxDeviceDirectory } from './useInboxDeviceNames'
import styles from './CodingWorkbenchInbox.module.scss'

type Selection = { project: string; session: string; view: InboxView; composer?: symbol }

function cardKey(card: InboxCard) {
  return JSON.stringify([card.host, card.grant, card.engine, card.source, card.generation,
    card.session, card.turn, card.item, card.kind, card.digest, card.questions])
}

export function CodingWorkbenchInbox({
  gateway, cloud, generation, snapshot, readError, refresh, target, drafts, onBack, onTargetHandled,
}: {
  gateway: InboxGateway
  cloud?: InboxDeviceDirectory
  generation: string
  snapshot?: InboxSnapshot
  readError?: string
  refresh: () => void
  target?: InboxTarget
  drafts?: Map<string, InboxTaskDraft>
  onBack?: () => void
  onTargetHandled?: (target: InboxTarget) => void
}) {
  const { t } = useTranslation()
  const [selection, setSelection] = useState<Selection>({ project: '', session: '', view: 'pending' })
  const [error, setError] = useState('')
  const [decisions, setDecisions] = useState<ReadonlyMap<string, DecisionSubmission>>(() => new Map())
  const [cancellation, setCancellation] = useState<{ operation?: InboxOperation; error?: string }>()
  const cancelLock = useRef(false)
  const tabsId = useId()
  const routed = useRef<InboxTarget>(undefined)
  const scroll = useRef<HTMLDivElement>(null)
  const { groups, owners, cardsByGroup, receipts, pending } = useMemo(() => inboxCatalog(snapshot), [snapshot])
  const scopedProject = selection.view === 'operations' ? '' : selection.project
  const selectedGroup = groups.find(group => group.id === selection.project)
  const group = scopedProject ? selectedGroup : undefined
  const cards = group && cardsByGroup.get(group.id)
  const sessions = useMemo(() => inboxSessions(group?.entries ?? [], cards ?? []), [group, cards])
  const currentSession = selection.session ? sessions.get(selection.session) : sessions.values().next().value
  const showSessionFilter = selection.view === 'sessions' && sessions.size > 0
  const pendingCards = group ? cards?.filter(card => card.status === 'pending') ?? [] : pending
  const visible = selection.view === 'pending' ? pendingCards : cards?.filter(card => card.session === currentSession?.id) ?? []
  const operations = snapshot?.operations ?? []
  const deviceName = useInboxDeviceNames(cloud, generation)
  const pendingCounts = useMemo(() => new Map([...cardsByGroup].map(([id, cards]) =>
    [id, cards.filter(card => card.status === 'pending').length])), [cardsByGroup])
  const pendingCount = selectedGroup ? pendingCounts.get(selectedGroup.id) ?? 0 : pending.length
  const viewError = (selection.view === 'operations' && cancellation?.error) || error || readError
  const taskScope = !scopedProject ? groups : group ? [group] : []
  const taskGroups = taskScope.flatMap(group => {
    const entries = group.entries.filter(entry => entry.execute)
    return entries.length ? [{ ...group, entries }] : []
  })

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [selection.view])

  useEffect(() => {
    if (!snapshot) return
    // 只在已确认的目录与卡片快照中裁剪，暂时读不到快照时保留原投递。
    setDecisions(current => {
      if (!current.size) return current
      const next = new Map<string, DecisionSubmission>()
      for (const cards of cardsByGroup.values()) {
        for (const card of cards) {
          if (!card.decisions?.length || (card.status !== 'pending' && card.status !== 'syncing')) continue
          const key = cardKey(card)
          const submission = current.get(key)
          if (submission) next.set(key, submission)
        }
      }
      return next.size === current.size ? current : next
    })
  }, [snapshot, cardsByGroup])

  useEffect(() => {
    if (snapshot && scopedProject && !group) {
      setSelection(current => current.project === scopedProject
        ? { project: '', session: '', view: current.view } : current)
    }
  }, [snapshot, scopedProject, group])

  useEffect(() => {
    if (!target || routed.current === target || !snapshot) return
    routed.current = target
    const owner = owners.get(inboxGrantKey(target.host, target.grant))
    const project = owner && groupId(owner)
    const targetSessions = project && inboxSessions(groups.find(group => group.id === project)?.entries ?? [], cardsByGroup.get(project) ?? [])
    if (project && targetSessions && targetSessions.has(target.session)) {
      setSelection({ project, session: target.session, view: 'sessions' })
      setError('')
    } else {
      setSelection({ project: '', session: '', view: 'pending' })
      setError(t('codingAgent.workbench.unavailableTarget'))
    }
    onTargetHandled?.(target)
  }, [target, snapshot, owners, groups, cardsByGroup, onTargetHandled, t])

  function chooseProject(project: string) {
    if (project === scopedProject) return
    setSelection(current => ({
      project, session: '', view: current.view === 'operations' ? 'pending' : current.view,
    }))
    setError('')
  }

  function chooseView(view: InboxView) {
    if (view === selection.view) return
    setSelection(current => ({
      project: current.project || (view === 'sessions' && groups.length === 1 ? groups[0].id : ''),
      session: current.session,
      view,
    }))
    setError('')
  }

  function openSession(owner: InboxProject, session: string) {
    setSelection({ project: groupId(owner), session, view: 'sessions' })
    setError('')
  }

  async function cancelTask(operation: InboxOperation) {
    if (cancelLock.current) return
    cancelLock.current = true
    setCancellation({ operation })
    try {
      await gateway.submit(generation, operation.host, operation.operation_id, 'cancel')
      refresh()
      setCancellation(undefined)
    } catch (cause) {
      setCancellation({ error: cause instanceof Error ? cause.message : String(cause) })
    } finally {
      cancelLock.current = false
    }
  }

  function cardView(card: InboxCard) {
    const owner = owners.get(inboxGrantKey(card.host, card.grant))
    const key = cardKey(card)
    return <InboxDecisionCard
      key={key}
      card={card} context={!group && owner ? [owner.name, deviceName(owner.host)].join(' · ') : undefined}
      operations={operations} submission={decisions.get(key)} updateSubmission={update => {
        setDecisions(current => {
          const previous = current.get(key)
          const next = update(previous)
          return next && next !== previous ? new Map(current).set(key, next) : current
        })
      }} send={async (id, command) => {
        await gateway.submit(generation, card.host, id, 'decision', command)
        refresh()
      }} />
  }

  function emptyPanel() {
    if (selection.view === 'operations') return <InboxEmptyState state="noDeliveries" />
    if (!groups.length) return <InboxEmptyState state="noProjects" />
    if (selection.view === 'pending') return <InboxEmptyState state={group ? 'noProjectPending' : 'noPending'}
      action={group && pending.length > 0 && <button type="button" className={styles['empty-link']} onClick={() => {
        chooseProject('')
        scroll.current?.focus({ preventScroll: true })
      }}>{t('codingAgent.workbench.showAllPending')}<ArrowRight size={14} aria-hidden="true" /></button>} />
    const state = !group ? 'chooseProject' : currentSession ? 'noMessages' : selection.session ? 'unavailableSession' : 'noSessions'
    return <InboxEmptyState state={state} />
  }

  const composer = selection.composer
  const title = t('codingAgent.workbench.title')
  const projectSelection = { projects: groups, selected: group?.id ?? '', deviceName, onChange: chooseProject }
  const sessionPicker = showSessionFilter && <SelectControl className={styles['session-filter']} aria-label={t('codingAgent.workbench.session')}
    value={currentSession?.id} prefix={<MessageSquare size={14} aria-hidden="true" />} placeholder={t('codingAgent.workbench.session')}
    popupMatchSelectWidth={280}
    showSearch={{ filterOption: (input, option) => option?.title?.toLocaleLowerCase().includes(input.toLocaleLowerCase()) ?? false }}
    options={[...sessions.values()].map(item => ({
      value: item.id,
      title: item.title || item.id,
      label: <span className={styles['session-option']}>
        {!!item.pinned_at && <Pin size={12} aria-label={t('codingAgent.workbench.pinned')} />}
        <span>{item.title || item.id}</span>
        {['active', 'inProgress'].includes(item.status ?? '') && <span className={styles['running-dot']} role="img" aria-label={t('codingAgent.running')} />}
      </span>,
    }))}
    onChange={session => setSelection(current => ({ ...current, session }))} />
  return <section className={styles.workspace} aria-label={title}>
    <InboxHeader title={title} refresh={refresh} onBack={onBack}
      tabs={<InboxTabs id={tabsId} active={selection.view} pending={pendingCount} onChange={chooseView} />}
      projectPicker={groups.length > 0 && <InboxProjectPicker {...projectSelection} />}
      sessionPicker={sessionPicker}
      task={taskGroups.length ? { open: !!composer, toggle: () => {
        setError('')
        setSelection(current => ({ ...current, composer: current.composer ? undefined : Symbol() }))
      } } : undefined} />
    <div className={styles.body} data-projects={groups.length > 0 || undefined}>
      {groups.length > 0 && <InboxProjects {...projectSelection} pending={pendingCounts} />}
      <div className={styles.main}>
        <div className={styles.scroll} ref={scroll} tabIndex={0} id={`${tabsId}-panel`}
          role="tabpanel" aria-labelledby={`${tabsId}-tab-${selection.view}`}>
          <div className={styles.column}>
            {viewError && <Alert type="warning" title={viewError}
              action={readError && <Button size="small" onClick={refresh}>{t('codingAgent.retry')}</Button>} />}
            {composer && <InboxTaskComposer groups={taskGroups} generation={generation} gateway={gateway}
              drafts={drafts} deviceName={deviceName}
              onClose={() => setSelection(current => ({ ...current, composer: undefined }))}
              onError={setError} onSubmit={() => {
                setSelection(current => current.composer === composer ? { ...current, composer: undefined, view: 'operations' } : current)
                refresh()
              }} />}
            <div className={styles['panel-content']} data-view={selection.view}>
              {!snapshot ? !readError && <div className={styles.loading} role="status"><Spin size="small" />{t('codingAgent.workbench.loading')}</div>
                : selection.view === 'operations' && operations.length > 0 ? <InboxDeliveries operations={operations}
                  receipts={receipts} deviceName={deviceName} onOpen={openSession}
                  cancelling={cancellation?.operation} onCancel={cancelTask} />
                  : selection.view !== 'operations' && visible.length > 0 ? visible.map(cardView) : (!composer || !taskGroups.length) && emptyPanel()}
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
}
