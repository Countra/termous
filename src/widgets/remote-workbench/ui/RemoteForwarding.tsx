import { useEffect, useState } from 'react'
import { Alert, Button, Modal, Spin, Tabs, Tooltip } from 'antd'
import { Activity, ChevronLeft, ChevronRight, FilePlus2, List, Plus, RefreshCw, Route } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ForwardingInstance, ForwardingProfile } from '@termous/remote-protocol/forwarding'
import { isTransientRemoteReadError, RemoteError, type RemoteClient } from '#entities/remote-control'
import { RemoteFeedback, remoteErrorText, type RemoteCopy } from '#features/remote-control'
import { modalSurfaceStyles } from '#shared/ui'
import { forwardingInstance, profileRef, type ForwardingAction, type ForwardingTab } from '../model/forwarding'
import { useRemoteForwarding } from '../model/useRemoteForwarding'
import { RemoteForwardingEditor, type ForwardingEditorTarget } from './RemoteForwardingEditor'
import { RemoteForwardingProfileRow, RemoteForwardingTaskRow } from './RemoteForwardingRows'
import { RemoteForwardingTask } from './RemoteForwardingTask'
import { RemoteForwardingTrust } from './RemoteForwardingTrust'
import styles from './RemoteForwarding.module.scss'
import panelStyles from './RemoteForwardingPanel.module.scss'

export function RemoteForwarding({ client, deviceName, active, connected, policyRevision, copy, taskIntent, onTaskIntentHandled }: {
  client: RemoteClient; deviceName: string; active: boolean; connected: boolean; policyRevision: bigint; copy: RemoteCopy
  taskIntent?: { id: string }; onTaskIntentHandled?: () => void
}) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<ForwardingTab>('profiles')
  const [pages, setPages] = useState([0])
  const [editor, setEditor] = useState<ForwardingEditorTarget>()
  const [detail, setDetail] = useState('')
  const [trust, setTrust] = useState<{ id: string; challengeId: string }>()
  const [deleting, setDeleting] = useState<ForwardingProfile>()
  const [taskRead, setTaskRead] = useState<{ id: string; value?: ForwardingInstance; error?: unknown }>()
  const [detailRevision, setDetailRevision] = useState(0)
  const offset = pages[pages.length - 1] ?? 0
  const state = useRemoteForwarding(client, active, connected, kind, offset, policyRevision, onApplied)
  const disabled = !connected || Boolean(state.pending)
  const working = disabled || state.busy
  const selectedRead = taskRead?.id === detail ? taskRead : undefined
  const taskError = selectedRead?.error
  const task = selectedRead?.value ?? (!taskError || isTransientRemoteReadError(taskError) ? state.page?.instances.find(item => item.id === detail) : undefined)
  const trustTask = trust?.id === detail ? task : state.page?.instances.find(item => item.id === trust?.id)
  const challenge = trustTask?.hostKeyChallengeId && trustTask.hostKeyChallengeId === trust?.challengeId ? trustTask : undefined

  useEffect(() => {
    if (!taskIntent || !active) return
    setKind('instances')
    setPages([0])
    setDetail(taskIntent.id)
    setTaskRead(undefined)
    setTrust(undefined)
    setEditor(undefined)
    setDeleting(undefined)
    onTaskIntentHandled?.()
  }, [active, taskIntent, onTaskIntentHandled])

  useEffect(() => {
    if (!active || !connected || !detail) return
    let current = true
    let reading = false
    let queued = false
    const read = async () => {
      if (document.hidden) return
      if (reading) { queued = true; return }
      reading = true
      try {
        const value = await forwardingInstance(client, detail)
        if (current) setTaskRead({ id: detail, value })
      } catch (error) {
        if (current) setTaskRead(previous => ({ id: detail, error,
          value: previous?.id === detail && isTransientRemoteReadError(error) ? previous.value : undefined }))
      } finally {
        reading = false
        if (queued && current) { queued = false; void read() }
      }
    }
    void read()
    const stop = client.onEvent(event => { if (event.type === 'forwarding_changed') void read() })
    const timer = window.setInterval(read, 3500)
    document.addEventListener('visibilitychange', read)
    return () => {
      current = false
      stop()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
    }
  }, [active, client, connected, detail, detailRevision, policyRevision])

  function select(tab: ForwardingTab) {
    setKind(tab)
    setPages([0])
    openDetail('')
  }

  function openDetail(id: string) {
    setDetail(id)
    setTaskRead(undefined)
    setTrust(undefined)
  }

  function onApplied(action: ForwardingAction['case']) {
    if (action === 'startTemporary' || action === 'startProfile') select('instances')
    if (action === 'create' || action === 'update' || action === 'startTemporary') setEditor(undefined)
    if (action === 'delete') setDeleting(undefined)
    if (action === 'hostKey') setTrust(undefined)
    if (action === 'stop' || action === 'restart' || action === 'hostKey') setDetailRevision(value => value + 1)
  }

  async function run(action: ForwardingAction, restartProfileId?: string) {
    const accepted = await state.run(action, restartProfileId)
    if (accepted) onApplied(action.case)
    return accepted
  }

  async function restart(instance: ForwardingInstance) {
    await run({ case: 'restart', value: { id: instance.id } }, instance.profileId)
  }

  async function stop(instance: ForwardingInstance) {
    await run({ case: 'stop', value: { id: instance.id } })
  }

  function openTrust(instance: ForwardingInstance) {
    setTrust({ id: instance.id, challengeId: instance.hostKeyChallengeId })
  }

  const error = state.error
  const operationMessage = state.pending ? t('forwards.remoteWorkbench.uncertain') : error ? forwardingError(error, copy, t) : undefined
  const dismissPending = state.pending ? state.clearPending : undefined
  const profilesView = kind === 'profiles'
  const hasRows = Boolean(state.page?.[kind].length)
  const nextOffset = state.page?.nextOffset ?? 0
  const refresh = <Tooltip title={copy.refresh}>
    <Button type="text" aria-label={copy.refresh} disabled={!connected} icon={<RefreshCw size={16} aria-hidden="true" />} onClick={state.refresh} />
  </Tooltip>
  const panel = <div className={styles.content}>
    {!connected && <RemoteFeedback tone="info" message={copy.recovering} />}
    {state.pending && <Alert type="warning" title={t('forwards.remoteWorkbench.uncertain')} closable onClose={state.clearPending} />}
    {Boolean(error) && <Alert type="error" title={forwardingError(error, copy, t)} />}
    {hasRows && <div className={styles.records}>
      <div className={styles.columns} aria-hidden="true">
        <span>{t('forwards.name')}</span><span>{t('forwards.remoteWorkbench.route')}</span><span>{t('forwards.remoteWorkbench.actions')}</span>
      </div>
      <ul className={styles.list}>
        {profilesView ? state.page?.profiles.map(profile => <RemoteForwardingProfileRow key={profile.id} profile={profile} deviceName={deviceName} working={working}
          onStart={() => void run({ case: 'startProfile', value: profileRef(profile) })} onEdit={() => setEditor({ kind: 'edit', profile })}
          onDelete={() => setDeleting(profile)} />) : state.page?.instances.map(instance => <RemoteForwardingTaskRow key={instance.id}
          task={instance} deviceName={deviceName} working={working} trustLabel={copy.trustTitle}
          onDetail={() => openDetail(instance.id)} onTrust={() => openTrust(instance)}
          onRestart={() => restart(instance)} onStop={() => stop(instance)} />)}
      </ul>
    </div>}
    {state.page && !hasRows && <div className={styles['empty-state']}>
      <span>{profilesView ? <List size={25} aria-hidden="true" /> : <Activity size={25} aria-hidden="true" />}</span>
      <p>{t(profilesView ? 'forwards.noProfiles' : 'forwards.remoteWorkbench.noTasks')}</p>
    </div>}
    {!state.page && !error && connected && <div className={styles['loading-state']} role="status"><Spin size="small" />{t('forwards.remoteWorkbench.refreshing')}</div>}
    {(pages.length > 1 || nextOffset > offset) && <nav className={styles.pagination} aria-label={t('forwards.title')}>
      <Tooltip title={copy.previousPage}><Button type="text" size="small" aria-label={copy.previousPage} disabled={!connected || pages.length === 1}
        icon={<ChevronLeft size={17} aria-hidden="true" />} onClick={() => setPages(value => value.slice(0, -1))} /></Tooltip>
      <span aria-live="polite">{t('forwards.remoteWorkbench.page', { page: pages.length })}</span>
      <Tooltip title={copy.nextPage}><Button type="text" size="small" aria-label={copy.nextPage} disabled={!connected || nextOffset <= offset}
        icon={<ChevronRight size={17} aria-hidden="true" />} onClick={() => setPages(value => value.includes(nextOffset) ? value : [...value, nextOffset])} /></Tooltip>
    </nav>}
  </div>

  return <section hidden={!active} className={styles.workspace} aria-label={t('forwards.title')}>
    <header className={styles.header}>
      <div className={styles.title}><span className={styles['title-icon']}><Route size={20} aria-hidden="true" /></span>
        <div><h2>{t('forwards.title')}</h2><span className={styles.device} title={deviceName}>{deviceName}</span></div>
      </div>
      <div className={styles['header-actions']}>
        <Button type={profilesView ? 'primary' : 'default'} icon={<FilePlus2 size={15} aria-hidden="true" />} disabled={working} onClick={() => setEditor({ kind: 'create' })}>{t('forwards.newProfile')}</Button>
        <Button type={profilesView ? 'default' : 'primary'} icon={<Plus size={15} aria-hidden="true" />} disabled={working} onClick={() => setEditor({ kind: 'temporary' })}>{t('forwards.remoteWorkbench.newTemporary')}</Button>
      </div>
    </header>
    <Tabs className={styles.tabs} activeKey={kind} onChange={key => select(key === 'profiles' ? 'profiles' : 'instances')} tabBarExtraContent={refresh}
      items={[
        { key: 'profiles', label: t('forwards.remoteWorkbench.profiles'), icon: <List size={15} aria-hidden="true" />, children: profilesView && panel },
        { key: 'instances', label: t('forwards.remoteWorkbench.tasks'), icon: <Activity size={15} aria-hidden="true" />, children: !profilesView && panel },
      ]} />
    {active && editor && <RemoteForwardingEditor client={client} target={editor} copy={copy} disabled={disabled} busy={state.busy}
      operationMessage={operationMessage} onDismissPending={dismissPending} onClose={() => setEditor(undefined)} run={run} />}
    {active && detail && !challenge && <RemoteForwardingTask task={task} deviceName={deviceName} copy={copy} connected={connected} working={working || Boolean(taskError)}
      error={taskError ? forwardingError(taskError, copy, t, 'taskUnavailable') : undefined} operationMessage={operationMessage} onDismissPending={dismissPending}
      instanceError={task?.errorCode ? forwardingError(new RemoteError(task.errorCode), copy, t) : undefined}
      onClose={() => openDetail('')} onRetry={() => setDetailRevision(value => value + 1)} onTrust={openTrust} onRestart={restart} onStop={stop} />}
    {active && deleting && <Modal open centered title={t('forwards.deleteProfileTitle')} rootClassName={modalSurfaceStyles.root}
      closable={!state.busy} mask={{ closable: !state.busy }} keyboard={!state.busy}
      onCancel={() => setDeleting(undefined)} okText={t('app.delete')} cancelText={copy.cancel} confirmLoading={state.busy}
      okButtonProps={{ danger: true, disabled }} onOk={() => void run({ case: 'delete', value: profileRef(deleting) })}>
      <div className={panelStyles['delete-detail']}><strong>{deleting.config?.name || deleting.id}</strong><p>{t('forwards.deleteProfileDescription')}</p></div>
      {operationMessage && <RemoteFeedback tone={dismissPending ? 'info' : 'warning'} message={operationMessage} onClose={dismissPending} closeLabel={copy.close} />}
    </Modal>}
    {active && challenge && <RemoteForwardingTrust key={challenge.hostKeyChallengeId} client={client} task={challenge} copy={copy}
      disabled={disabled} busy={state.busy} operationMessage={operationMessage} onDismissPending={dismissPending} close={() => setTrust(undefined)} run={run} />}
  </section>
}

function forwardingError(error: unknown, copy: RemoteCopy, t: (key: string) => string, notFound: 'noSavedProfile' | 'taskUnavailable' = 'noSavedProfile') {
  if (error instanceof RemoteError) {
    switch (error.code) {
      case 'forward_profile_changed': return t('forwards.remoteWorkbench.versionChanged')
      case 'forward_state_changed': return t('forwards.remoteWorkbench.stateChanged')
      case 'forward_already_running': return t('forwards.remoteWorkbench.alreadyRunning')
      case 'not_found': return t(`forwards.remoteWorkbench.${notFound}`)
    }
  }
  return remoteErrorText(copy, error)
}
