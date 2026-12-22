import { Button, Progress, Radio, Tooltip, type MenuProps } from 'antd'
import { ArrowDownLeft, ArrowUpRight, File, FolderOpen, FolderSync, History, Pause, Play, Trash2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeviceShareTaskAction, RemoteTransferTask } from '#common/contracts'
import { formatShareRemaining, ShareOverflowMenu, SharePathTag, shareTaskActive, shareTaskInHistory } from '#features/device-sharing'
import { formatBytes, formatDate } from '#shared/format'
import { termousPopupProps } from '#shared/ui'
import { FileDeliveryIcon } from './FileDeliveryIcon'
import styles from './RemoteFileTransferPanel.module.scss'

type Section = 'current' | 'history'

interface RowActions {
  ready: boolean
  busy: boolean
  recovering: boolean
  errorText(code: string): string
  onAction(id: string, action: DeviceShareTaskAction): void
  onReveal(id: string, file: string): void
  onDelete(id: string): void
}

export function FileDeliveryList({ tasks, section, onSection, send, ...actions }: RowActions & {
  tasks: RemoteTransferTask[]
  section: Section
  onSection(section: Section): void
  send: ReactNode
}) {
  const { t } = useTranslation()
  const history = tasks.filter(shareTaskInHistory)
  const current = tasks.filter(task => !shareTaskInHistory(task))
  const selected = section === 'current' ? current : history
  return <section className={styles.transfers} aria-label={t('deviceSharing.transfers')}>
    <div className={styles['list-toolbar']}>
      <Radio.Group value={section} className={styles.filter} aria-label={t('deviceSharing.transfers')}
        onChange={event => onSection(event.target.value === 'history' ? 'history' : 'current')}>
        <Radio.Button value="current">{t('remoteFileTransfer.current')}<span>{current.length}</span></Radio.Button>
        <Radio.Button value="history">{t('remoteFileTransfer.history')}<span>{history.length}</span></Radio.Button>
      </Radio.Group>
      <div className={styles.sender}>
        {actions.ready && <span>{t('remoteFileTransfer.hint')}</span>}
        {send}
      </div>
    </div>
    {selected.length ? <ul className={styles.list} key={section}>
      {selected.map(task => <FileDeliveryRow key={task.id} task={task} {...actions} />)}
    </ul> : <div className={styles.empty} role="status">
      {section === 'current' ? <FileDeliveryIcon size={25} /> : <History size={25} aria-hidden="true" />}
      <span>{t(section === 'current' ? 'remoteFileTransfer.empty' : 'deviceSharing.noTransferHistory')}</span>
    </div>}
  </section>
}

function FileDeliveryRow({ task, ready, busy, recovering, errorText, onAction, onReveal, onDelete }: RowActions & { task: RemoteTransferTask }) {
  const { t, i18n } = useTranslation()
  const active = shareTaskActive(task)
  const completed = task.state === 'completed'
  const historical = shareTaskInHistory(task)
  const sent = task.direction === 'send'
  const stale = active && !ready
  const reconnecting = task.state === 'reconnecting' || recovering && active && task.phase !== 'preparing'
  const state = reconnecting ? 'reconnecting' : stale ? 'pending' : task.state
  const phase = stale || reconnecting || state === 'waiting_resources' ? undefined : task.phase
  const label = reconnecting ? t('remoteFileTransfer.reconnecting') : phase === 'preparing' ? t('remoteFileTransfer.preparing') :
    t(`deviceSharing.taskStates.${phase || state}`, { defaultValue: t('deviceSharing.taskStates.pending') })
  const total = Math.max(0, Number(task.total_bytes) || 0)
  const bytes = Math.max(0, Number(task.bytes) || 0)
  const progress = completed ? 100 : total > 0 ? Math.min(99.9, 100 * bytes / total) : 0
  const moving = state === 'running' && !phase
  const speed = moving ? task.receive_speed_bps ?? task.speed_bps ?? 0 : 0
  const eta = moving ? formatShareRemaining(task.remaining_seconds, i18n.resolvedLanguage) : undefined
  const path = !stale && !reconnecting && (task.path === 'direct' || task.path === 'relay' || task.path === 'relayed') ? task.path : undefined
  const preference = t(`deviceSharing.policy.${task.transport_policy ?? ''}`, { defaultValue: t('deviceSharing.policy.unknown') })
  const reason = !stale && (!active && !completed || state === 'waiting_resources') ? task.error_code : undefined
  const timestamp = historical ? task.finished_at || task.created_at : undefined
  const files = task.saved_files ?? []
  const name = files.length === 1 ? files[0].name : task.name || t('remoteFileTransfer.title')
  const Direction = sent ? ArrowUpRight : ArrowDownLeft
  const disabled = !ready || busy
  const act = (command: DeviceShareTaskAction) => onAction(task.id, command)
  const button = (hint: string, icon: React.ReactNode, activate: () => void) => <Tooltip {...termousPopupProps} title={hint} trigger={['hover', 'focus']}>
    <Button size="small" type="text" icon={icon} disabled={disabled} onClick={activate} aria-label={hint} />
  </Tooltip>
  const menu: NonNullable<MenuProps['items']> = []
  if (active && state !== 'saving' || state === 'paused') menu.push({
    key: 'cancel', icon: <X size={15} />, danger: true, label: t('deviceSharing.cancelTransfer'), onClick: () => act('cancel'),
  })
  if (completed && files.length > 1) menu.push({
    key: 'files', type: 'group', label: t('deviceSharing.openFolder'),
    children: files.map(file => ({ key: file.id, icon: <File size={15} />, label: <span className={styles['menu-name']} title={file.name}>{file.name}</span>,
      onClick: () => onReveal(task.id, file.id) })),
  })
  if (historical) menu.push({
    key: 'delete', icon: <Trash2 size={15} />, danger: true, label: t('deviceSharing.deleteRecord'), onClick: () => onDelete(task.id),
  })

  return <li className={styles.task} data-state={state}>
    <div className={styles['task-header']}>
      <span className={styles.direction} data-sent={sent}><Direction size={17} strokeWidth={1.8} aria-hidden="true" /></span>
      <div className={styles.identity}>
        <strong title={name}>{name}</strong>
        <div className={styles.meta}>
          <span>{t(sent ? 'remoteFileTransfer.sent' : 'remoteFileTransfer.received')}</span>
          {path && <SharePathTag path={path} preference={preference} />}
          {timestamp && <time dateTime={timestamp}>{formatDate(timestamp)}</time>}
        </div>
      </div>
      <div className={styles.actions}>
        <span className={styles.state}>{label}</span>
        {sent && active && state !== 'saving' && button(t('deviceSharing.pause'), <Pause size={15} />, () => act('pause'))}
        {sent && ['paused', 'failed', 'uncertain'].includes(state) && button(t('deviceSharing.resume'), <Play size={15} />, () => act('resume'))}
        {!sent && state === 'uncertain' && button(t('remoteFileTransfer.checkSaved'), <FolderSync size={15} />, () => act('reconcile'))}
        {completed && files.length === 1 && button(t('deviceSharing.openFolder'), <FolderOpen size={15} />, () => onReveal(task.id, files[0].id))}
        {!!menu.length && <ShareOverflowMenu label={t('deviceSharing.transferActions')} items={menu} disabled={disabled} />}
      </div>
    </div>
    <div className={styles.detail}>
      {!historical && <Progress percent={progress} size="small" showInfo={false} aria-label={t('deviceSharing.progress')} />}
      <div className={styles.metrics}>
        {!historical && total > 0 && <span>{Math.floor(progress)}%</span>}
        <span>{completed ? formatBytes(total) : `${formatBytes(bytes)} / ${formatBytes(total)}`}</span>
        {speed > 0 && <span className={styles.rate}>{formatBytes(speed)}/s</span>}
        {eta && <span>{t('deviceSharing.timeRemaining', { duration: eta })}</span>}
      </div>
      {reason && <p className={styles.reason}>{errorText(reason)}</p>}
    </div>
  </li>
}
