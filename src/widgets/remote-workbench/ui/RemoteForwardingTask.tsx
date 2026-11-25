import { useRef } from 'react'
import { Button, Spin } from 'antd'
import { Activity, ArrowDown, ArrowUp, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ForwardingInstance } from '@termous/remote-protocol/forwarding'
import { ForwardModeBadge, ForwardRuntimeActions, ForwardStateFeedback } from '#features/forwards'
import { RemoteFeedback, type RemoteCopy } from '#features/remote-control'
import { formatBytes } from '#shared/format'
import { forwardingMode, runtimeView } from '../model/forwarding'
import { RemoteForwardingPanel } from './RemoteForwardingPanel'
import { RemoteForwardingRoute } from './RemoteForwardingRoute'
import workbenchStyles from './RemoteForwarding.module.scss'
import styles from './RemoteForwardingTask.module.scss'

export function RemoteForwardingTaskStatus({ instance, announce }: { instance: ForwardingInstance; announce?: boolean }) {
  const { t } = useTranslation()
  return <span className={workbenchStyles.status} data-status={instance.status} role={announce ? 'status' : undefined}>
    <i aria-hidden="true" />{t(`forwards.status.${instance.status}`, { defaultValue: instance.status || '—' })}
  </span>
}

export function RemoteForwardingTask({ task, error, operationMessage, instanceError, deviceName, copy, connected, working, onDismissPending, onClose, onRetry, onTrust, onRestart, onStop }: {
  task?: ForwardingInstance; error?: string; operationMessage?: string; instanceError?: string; deviceName: string; copy: RemoteCopy
  connected: boolean; working: boolean
  onDismissPending?(): void
  onClose(): void; onRetry(): void; onTrust(task: ForwardingInstance): void; onRestart(task: ForwardingInstance): Promise<void>; onStop(task: ForwardingInstance): Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const heading = useRef<HTMLHeadingElement>(null)
  const runtime = task ? runtimeView(task, instanceError) : undefined

  function invoke(action: (instance: ForwardingInstance) => Promise<void>, instance: ForwardingInstance) {
    // 操作按钮随任务状态禁用，把焦点留在抽屉内。
    heading.current?.focus({ preventScroll: true })
    return action(instance)
  }

  return <RemoteForwardingPanel
    title={t('forwards.remoteWorkbench.detail')}
    icon={Activity}
    closeLabel={copy.close}
    onClose={onClose}
    footer={task && runtime && <div className={styles['task-actions']}>
      {task.hostKeyChallengeId && <Button type="primary" icon={<ShieldCheck size={15} aria-hidden="true" />} disabled={working} onClick={() => onTrust(task)}>{copy.trustTitle}</Button>}
      <ForwardRuntimeActions forward={runtime} disabled={working} showLabels onRestart={() => invoke(onRestart, task)} onStop={() => invoke(onStop, task)} />
    </div>}
  >
    {!connected && !operationMessage && <RemoteFeedback tone="info" message={copy.recovering} />}
    {error && <RemoteFeedback message={error} action={connected ? <Button size="small" onClick={onRetry}>{copy.retry}</Button> : undefined} />}
    {task && runtime ? <div className={styles['task-body']}>
      <header className={styles['task-heading']}>
        <h3 ref={heading} tabIndex={-1}>{task.config?.name || task.id}</h3>
        <div className={workbenchStyles['row-meta']}><ForwardModeBadge mode={forwardingMode(task.config?.mode)} compact /><RemoteForwardingTaskStatus instance={task} announce /></div>
        {task.config?.description && <p>{task.config.description}</p>}
      </header>
      <RemoteForwardingRoute config={task.config} address={task.boundAddress} sshHost={task.sshHost} deviceName={deviceName} detailed />
      <ForwardStateFeedback forward={runtime} />
      <section className={styles.section}>
        <h4>{t('forwards.remoteWorkbench.connectionStats')}</h4>
        <div className={styles.statistics}>
          <dl className={styles['connection-counts']}>
            <div><dt>{t('forwards.remoteWorkbench.activeConnections')}</dt><dd>{task.activeConnections.toLocaleString(i18n.resolvedLanguage)}</dd></div>
            <div><dt>{t('forwards.remoteWorkbench.totalConnections')}</dt><dd>{task.totalConnections.toLocaleString(i18n.resolvedLanguage)}</dd></div>
          </dl>
          <dl className={styles['traffic-totals']}>
            <div><dt><ArrowUp size={14} aria-hidden="true" />{t('forwards.sent')}</dt><dd>{formatBytes(Number(task.bytesOut))}</dd></div>
            <div><dt><ArrowDown size={14} aria-hidden="true" />{t('forwards.received')}</dt><dd>{formatBytes(Number(task.bytesIn))}</dd></div>
          </dl>
        </div>
      </section>
    </div> : connected && !error && <div className={workbenchStyles['loading-state']} role="status"><Spin size="small" />{t('forwards.remoteWorkbench.refreshing')}</div>}
    {operationMessage && <RemoteFeedback tone={onDismissPending ? 'info' : 'warning'} message={operationMessage} onClose={onDismissPending} closeLabel={copy.close} />}
  </RemoteForwardingPanel>
}
