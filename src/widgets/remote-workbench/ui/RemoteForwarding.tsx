import { useEffect, useState } from 'react'
import { Alert, Button, Empty, Modal, Popconfirm, Space, Spin, Tabs, Tag } from 'antd'
import { FilePlus2, Play, Plus, RefreshCw, Route } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ForwardingConfig, ForwardingInstance } from '@termous/remote-protocol/forwarding'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { ForwardModeBadge, ForwardRuntimeActions, ForwardStateFeedback } from '#features/forwards'
import { remoteErrorText, type RemoteCopy } from '#features/remote-control'
import { formatBytes } from '#shared/format'
import { endpoint, forwardingInstance, forwardingMode, forwardingProfile, profileRef, runtimeView, type ForwardingTab } from '../model/forwarding'
import { useRemoteForwarding } from '../model/useRemoteForwarding'
import { RemoteForwardingEditor, type ForwardingEditorTarget } from './RemoteForwardingEditor'
import { RemoteForwardingTrust } from './RemoteForwardingTrust'
import styles from './RemoteForwarding.module.scss'

export function RemoteForwarding({ client, deviceName, active, connected, policyRevision, copy, taskIntent, onTaskIntentHandled }: {
  client: RemoteClient; deviceName: string; active: boolean; connected: boolean; policyRevision: bigint; copy: RemoteCopy
  taskIntent?: {id: string}; onTaskIntentHandled?: () => void
}) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<ForwardingTab>('profiles')
  const [pages, setPages] = useState([0])
  const [editor, setEditor] = useState<ForwardingEditorTarget>()
  const [detail, setDetail] = useState('')
  const [trust, setTrust] = useState('')
  const [restartError, setRestartError] = useState<unknown>()
  const [directTask, setDirectTask] = useState<ForwardingInstance>()
  const [detailError, setDetailError] = useState<unknown>()
  const offset = pages[pages.length - 1] ?? 0
  const state = useRemoteForwarding(client, active, connected, kind, offset, policyRevision, action => {
    if (action === 'startTemporary' || action === 'startProfile') select('instances')
    if (action === 'create' || action === 'update' || action === 'startTemporary') setEditor(undefined)
    if (action === 'hostKey') setTrust('')
  })
  const disabled = !connected || Boolean(state.pending)
  const working = disabled || state.busy
  const task = state.page?.instances.find(item => item.id === detail) ?? (directTask?.id === detail ? directTask : undefined)
  const challenge = state.page?.instances.find(item => item.id === trust && item.hostKeyChallengeId)
    ?? (directTask?.id === trust && directTask.hostKeyChallengeId ? directTask : undefined)
  useEffect(() => {
    if (!taskIntent || !active) return
    setKind('instances')
    setPages([0])
    setDetail(taskIntent.id)
    setTrust('')
    onTaskIntentHandled?.()
  }, [active, taskIntent, onTaskIntentHandled])
  useEffect(() => {
    setDirectTask(undefined)
    setDetailError(undefined)
    if (!active || !connected || !detail) return
    let activeRead = true
    let reading = false
    const read = () => {
      if (document.hidden || reading) return
      reading = true
      void forwardingInstance(client, detail).then(value => {
        if (activeRead) {setDirectTask(value); setDetailError(undefined)}
      }).catch(reason => {
        if (activeRead) {setDirectTask(undefined); setDetailError(reason)}
      }).finally(() => {reading = false})
    }
    read()
    const timer = window.setInterval(read, 3500)
    return () => {activeRead = false; window.clearInterval(timer)}
  }, [active, client, connected, detail, policyRevision])
  const select = (tab: ForwardingTab) => {
    setKind(tab)
    setPages([0])
    setDetail('')
    setTrust('')
  }
  const restart = async (value: ForwardingInstance) => {
    setRestartError(undefined)
    try {
      const profile = value.profileId ? await forwardingProfile(client, value.profileId) : undefined
      await state.run({ case: 'restart', value: { id: value.id, version: profile?.version } })
    } catch (error) { setRestartError(error) }
  }
  const error = state.error ?? restartError
  const profiles = state.page?.profiles ?? []
  const instances = state.page?.instances ?? []
  return <section hidden={!active} className={styles.workspace}>
    <header className={styles.header}>
      <div className={styles.title}><Route size={20} aria-hidden="true" /><div><h2>{t('forwards.title')}</h2><span>{deviceName}</span></div></div>
      <Space wrap>
        <Button icon={<RefreshCw size={15} />} aria-label={copy.refresh} disabled={!connected} onClick={state.refresh} />
        <Button icon={<FilePlus2 size={15} />} disabled={working} onClick={() => setEditor({ kind: 'create' })}>{t('forwards.newProfile')}</Button>
        <Button type="primary" icon={<Plus size={15} />} disabled={working} onClick={() => setEditor({ kind: 'temporary' })}>{t('forwards.remoteWorkbench.newTemporary')}</Button>
      </Space>
    </header>
    <Tabs activeKey={kind} onChange={key => select(key === 'profiles' ? 'profiles' : 'instances')}
      items={[{ key: 'profiles', label: t('forwards.remoteWorkbench.profiles') }, { key: 'instances', label: t('forwards.remoteWorkbench.tasks') }]} />
    {state.pending && <Alert type="warning" title={t('forwards.remoteWorkbench.uncertain')} closable onClose={state.clearPending} />}
    {Boolean(error) && <Alert type="error" title={forwardingError(error, copy, t)} />}
    {state.page ? <div className={styles.list}>
      {kind === 'profiles' ? profiles.map(profile => <article className={styles.row} key={profile.id}>
        <ForwardSummary config={profile.config} fallback={profile.id} deviceName={deviceName} sshHost={profile.sshHost} />
        <Space wrap>
          {profile.config?.autoStart && <Tag>{t('forwards.autoStartBadge')}</Tag>}
          <Button icon={<Play size={14} />} disabled={working} onClick={() => void state.run({ case: 'startProfile', value: profileRef(profile) })
            .then(accepted => { if (accepted) select('instances') })}>{t('forwards.start')}</Button>
          <Button type="text" disabled={working} onClick={() => setEditor({ kind: 'edit', profile })}>{t('forwards.editProfile')}</Button>
          <Popconfirm title={t('forwards.deleteProfileTitle')} description={t('forwards.deleteProfileDescription')}
            okText={copy.confirm} cancelText={copy.cancel} onConfirm={() => state.run({ case: 'delete', value: profileRef(profile) })}>
            <Button type="text" danger disabled={working}>{t('forwards.deleteProfileTitle').replace(/[?？]$/, '')}</Button>
          </Popconfirm>
        </Space>
      </article>) : instances.map(instance => {
        const runtime = runtimeView(instance, instance.errorCode && instance.status === 'failed' ? forwardingError(new RemoteError(instance.errorCode), copy, t) : undefined)
        return <article className={styles.row} key={instance.id}>
          <ForwardSummary config={instance.config} fallback={instance.id} address={instance.boundAddress} deviceName={deviceName} sshHost={instance.sshHost} />
          <Space wrap>
            <ForwardTaskStatus instance={instance} error={runtime.last_error} />
            {instance.hostKeyChallengeId && <Button disabled={working} onClick={() => setTrust(instance.id)}>{copy.trustTitle}</Button>}
            <Button type="text" onClick={() => setDetail(instance.id)}>{t('forwards.remoteWorkbench.detail')}</Button>
            <ForwardRuntimeActions forward={runtime} disabled={working} onRestart={() => restart(instance)}
              onStop={async () => { await state.run({ case: 'stop', value: { id: instance.id } }) }} />
          </Space>
        </article>
      })}
      {!(kind === 'profiles' ? profiles.length : instances.length) && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={kind === 'profiles' ? t('forwards.noProfiles') : t('forwards.remoteWorkbench.noTasks')} />}
    </div> : !error && <Spin className={styles.spinner} aria-label={t('forwards.remoteWorkbench.refreshing')} />}
    {(pages.length > 1 || Boolean(state.page?.nextOffset)) && <Space className={styles.pagination}>
      {pages.length > 1 && <Button onClick={() => setPages(value => value.slice(0, -1))}>{copy.previousPage}</Button>}
      {state.page && state.page.nextOffset > offset && <Button onClick={() => setPages(value => [...value, state.page!.nextOffset])}>{copy.nextPage}</Button>}
    </Space>}
    {active && editor && <RemoteForwardingEditor client={client} target={editor} copy={copy} disabled={disabled} busy={state.busy}
      operationMessage={state.pending ? t('forwards.remoteWorkbench.uncertain') : error ? forwardingError(error, copy, t) : undefined}
      onClose={() => setEditor(undefined)} run={async action => {
        const accepted = await state.run(action)
        if (accepted && action.case === 'startTemporary') select('instances')
        return accepted
      }} />}
    {active && detail && !trust && <Modal open centered title={t('forwards.remoteWorkbench.detail')} onCancel={() => setDetail('')} footer={null}>
      {detailError && !task ? <Alert title={forwardingError(detailError, copy, t)} type="error" /> : !task ? <Spin /> : <>
      <ForwardSummary config={task.config} fallback={task.id} address={task.boundAddress} deviceName={deviceName} sshHost={task.sshHost} />
      <ForwardTaskStatus instance={task} error={task.errorCode && task.status === 'failed' ? forwardingError(new RemoteError(task.errorCode), copy, t) : undefined} />
      <dl className={styles.details}>
        <dt>{t('forwards.connections')}</dt><dd>{task.activeConnections} / {task.totalConnections.toString()}</dd>
        <dt>{t('forwards.sent')}</dt><dd>{formatBytes(Number(task.bytesOut))}</dd>
        <dt>{t('forwards.received')}</dt><dd>{formatBytes(Number(task.bytesIn))}</dd>
      </dl>
      {task.hostKeyChallengeId && <Button onClick={() => setTrust(task.id)} disabled={working}>{copy.trustTitle}</Button>}
      </>}
    </Modal>}
    {active && challenge && <RemoteForwardingTrust key={challenge.hostKeyChallengeId} client={client} task={challenge} copy={copy}
      disabled={disabled} busy={state.busy} close={() => setTrust('')} run={state.run} />}
  </section>
}

function ForwardSummary({ config, fallback, address, deviceName, sshHost }: {
  config?: ForwardingConfig; fallback: string; address?: string; deviceName: string; sshHost: string
}) {
  const { t } = useTranslation()
  const mode = forwardingMode(config?.mode)
  const actual = mode === 'remote' ? '' : address
  const listening = actual || endpoint(config?.bindHost ?? '', config?.bindPort ?? 0)
  return <div className={styles.summary}>
    <Space wrap><strong>{config?.name || fallback}</strong><ForwardModeBadge mode={mode} compact /></Space>
    <span>{actual ? t('forwards.remoteWorkbench.listen') : t('forwards.remoteWorkbench.requestedBind')}
      {' · '}{mode === 'remote' ? sshHost || t('forwards.route.remoteListen') : deviceName} <code>{listening}</code></span>
    {mode !== 'dynamic' && <span>{t('forwards.remoteWorkbench.target')} <code>{endpoint(config?.targetHost ?? '', config?.targetPort ?? 0)}</code></span>}
    {config?.description && <span>{config.description}</span>}
  </div>
}

function ForwardTaskStatus({ instance, error }: { instance: ForwardingInstance; error?: string }) {
  const { t } = useTranslation()
  if (instance.status === 'cleanup_pending') return <Tag color="gold">{t('forwards.status.cleanup_pending')}</Tag>
  if (instance.status === 'running') return <Tag color="success">{t('forwards.running')}</Tag>
  if (instance.status === 'stopped') return <Tag>{t('forwards.status.stopped')}</Tag>
  return <ForwardStateFeedback forward={runtimeView(instance, error)} compact />
}

function forwardingError(error: unknown, copy: RemoteCopy, t: (key: string) => string) {
  if (error instanceof RemoteError) {
    switch (error.code) {
      case 'forward_profile_changed': return t('forwards.remoteWorkbench.versionChanged')
      case 'forward_state_changed': return t('forwards.remoteWorkbench.stateChanged')
      case 'forward_already_running': return t('forwards.remoteWorkbench.alreadyRunning')
      case 'not_found': return t('forwards.remoteWorkbench.noSavedProfile')
    }
  }
  return remoteErrorText(copy, error)
}
