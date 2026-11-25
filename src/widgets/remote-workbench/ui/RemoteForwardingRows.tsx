import { Button, Tooltip } from 'antd'
import { ChevronRight, Ellipsis, Pencil, Play, ShieldCheck, Trash2, Zap } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ForwardingInstance, ForwardingProfile } from '@termous/remote-protocol/forwarding'
import { ForwardModeBadge, ForwardRuntimeActions } from '#features/forwards'
import { ActionDropdown } from '#shared/ui'
import { forwardingMode, runtimeView } from '../model/forwarding'
import { RemoteForwardingRoute } from './RemoteForwardingRoute'
import { RemoteForwardingTaskStatus } from './RemoteForwardingTask'
import styles from './RemoteForwarding.module.scss'

export function RemoteForwardingProfileRow({ profile, deviceName, working, onStart, onEdit, onDelete }: {
  profile: ForwardingProfile; deviceName: string; working: boolean; onStart(): void; onEdit(): void; onDelete(): void
}) {
  const { t } = useTranslation()
  const config = profile.config
  const name = config?.name || profile.id
  const actionsLabel = t('forwards.remoteWorkbench.moreActions', { name })

  return <li className={styles.row}>
    <div className={styles['row-identity']}>
      <strong className={styles['row-name']} title={name}>{name}</strong>
      <div className={styles['row-meta']}>
        <ForwardModeBadge mode={forwardingMode(config?.mode)} compact />
        {config?.autoStart && <span className={styles['auto-start']} title={t('forwards.autoStart')}><Zap size={12} aria-hidden="true" />{t('forwards.autoStartBadge')}</span>}
      </div>
      {config?.description && <span className={styles['row-description']} title={config.description}>{config.description}</span>}
    </div>
    <RemoteForwardingRoute config={config} deviceName={deviceName} sshHost={profile.sshHost} />
    <div className={styles['row-actions']}>
      <Button size="small" className={styles.start} icon={<Play size={14} aria-hidden="true" />} disabled={working} onClick={onStart}>{t('forwards.start')}</Button>
      <ActionDropdown placement="bottomRight" disabled={working}
        menu={{
          items: [
            { key: 'edit', label: t('forwards.editProfile'), icon: <Pencil size={14} aria-hidden="true" />, onClick: onEdit },
            { key: 'delete', label: t('app.delete'), icon: <Trash2 size={14} aria-hidden="true" />, danger: true, onClick: onDelete },
          ],
        }}>
        <Button type="text" size="small" aria-label={actionsLabel} aria-haspopup="menu" title={actionsLabel} disabled={working} icon={<Ellipsis size={17} aria-hidden="true" />} />
      </ActionDropdown>
    </div>
  </li>
}

export function RemoteForwardingTaskRow({ task, deviceName, working, trustLabel, onDetail, onTrust, onRestart, onStop }: {
  task: ForwardingInstance; deviceName: string; working: boolean; trustLabel: string
  onDetail(): void; onTrust(): void; onRestart(): Promise<void>; onStop(): Promise<void>
}) {
  const { t } = useTranslation()
  const name = task.config?.name || task.id

  return <li className={`${styles.row} ${styles['task-row']}`}>
    <button type="button" className={styles['task-trigger']} aria-label={`${t('forwards.remoteWorkbench.detail')} · ${name}`} aria-haspopup="dialog" onClick={onDetail}>
      <span className={styles['row-identity']}>
        <span className={styles['row-name']} title={name}>{name}</span>
        <span className={styles['row-meta']}>
          <ForwardModeBadge mode={forwardingMode(task.config?.mode)} compact />
          <RemoteForwardingTaskStatus instance={task} />
        </span>
      </span>
      <RemoteForwardingRoute config={task.config} address={task.boundAddress} deviceName={deviceName} sshHost={task.sshHost} />
      <ChevronRight className={styles['task-chevron']} size={16} aria-hidden="true" />
    </button>
    <div className={styles['row-actions']}>
      {task.hostKeyChallengeId && <Tooltip title={trustLabel}>
        <Button type="text" size="small" aria-label={trustLabel} icon={<ShieldCheck size={16} aria-hidden="true" />} disabled={working} onClick={onTrust} />
      </Tooltip>}
      <ForwardRuntimeActions forward={runtimeView(task)} disabled={working} onRestart={onRestart} onStop={onStop} />
    </div>
  </li>
}
