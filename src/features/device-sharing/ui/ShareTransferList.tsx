import { Button, Progress, Radio } from 'antd'
import type { MenuProps } from 'antd'
import { ArrowDownToLine, Check, CirclePause, File, FolderOpen, History, Play, RefreshCw, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeviceSharePeer, DeviceShareTask, DeviceShareTaskAction, DeviceSharingBridge } from '#common/contracts'
import { formatBytes, formatDate } from '#shared/format'
import { ConfirmDialog, FeedbackMessage } from '#shared/ui'
import { formatShareRemaining, shareError, shareTaskInHistory, shareTaskState } from '../model/presentation'
import { shareResult } from '../model/useDeviceShares'
import { ShareOverflowMenu } from './ShareOverflowMenu'
import { SharePathTag } from './SharePathTag'
import styles from './ShareTransfers.module.scss'

const pausable = new Set(['queued', 'connecting', 'running', 'reconnecting', 'waiting_resources'])
const resumable = new Set(['paused', 'failed'])
const cancellable = new Set([...pausable, 'paused'])

type Filter = 'current' | 'history'

interface Props {
  bridge: DeviceSharingBridge
  generation: string
  tasks: DeviceShareTask[]
  peers: DeviceSharePeer[]
  estimatesAvailable: boolean
  changed(): Promise<void>
}

export function ShareTransferList({ bridge, generation, tasks, peers, estimatesAvailable, changed }: Props) {
  const { t } = useTranslation()
  const current = tasks.filter(task => !shareTaskInHistory(task))
  const history = tasks.filter(shareTaskInHistory)
  const [filter, setFilter] = useState<Filter>()
  const section = filter ?? (current.length || !history.length ? 'current' : 'history')
  const [removal, setRemoval] = useState<DeviceShareTask>()
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string>()
  const deletePending = useRef(false)
  const list = section === 'current' ? current : history
  const sources = new Map(peers.map(peer => [peer.id, peer.name]))

  async function remove() {
    if (!removal || deletePending.current) return
    deletePending.current = true
    setFilter('history')
    setDeleting(true)
    setError(undefined)
    const response = await shareResult(() => bridge.deleteTask(generation, removal.id), { uncertainOnDisconnect: true })
    await changed()
    deletePending.current = false
    setDeleting(false)
    if (response.ok) {
      setRemoval(undefined)
    } else {
      setError(response.uncertain ? t('deviceSharing.resultUnknown') : shareError(t, response.code))
    }
  }

  return <section className={styles.panel} aria-label={t('deviceSharing.transfers')}>
    <Radio.Group className={styles.filter} value={section} onChange={event => setFilter(event.target.value)}
      optionType="button" role="radiogroup" aria-label={t('deviceSharing.transferFilter')}
      options={[
        { value: 'current', label: t('deviceSharing.transferCurrent', { count: current.length }) },
        { value: 'history', label: t('deviceSharing.transferHistory', { count: history.length }) },
      ]} />
    {list.length ? <ul className={styles.list}>
      {list.map(task => <ShareTransferRow key={task.id} task={task} source={sources.get(task.source_id) || task.source_id}
        bridge={bridge} generation={generation} estimatesAvailable={estimatesAvailable} changed={changed} askDelete={() => setRemoval(task)}
        showCurrent={() => setFilter('current')} />)}
    </ul> : <div className={styles.empty} role="status">
      {section === 'current' ? <ArrowDownToLine size={26} aria-hidden="true" /> : <History size={26} aria-hidden="true" />}
      {t(section === 'current' ? 'deviceSharing.noCurrentTransfers' : 'deviceSharing.noTransferHistory')}
    </div>}
    <ConfirmDialog open={!!removal} title={t('deviceSharing.deleteTaskTitle')} description={t('deviceSharing.deleteTaskHint')}
      danger confirmLabel={t('deviceSharing.deleteRecord')} confirmLoading={deleting}
      onCancel={() => { if (!deletePending.current) setRemoval(undefined) }} onConfirm={() => void remove()} />
    {error && <FeedbackMessage type="error" title={t('deviceSharing.operationFailed')} description={error} duration={5} onClose={() => setError(undefined)} />}
  </section>
}

function ShareTransferRow({ bridge, generation, task, source, estimatesAvailable, changed, askDelete, showCurrent }: Pick<Props, 'bridge' | 'generation' | 'estimatesAvailable' | 'changed'> & {
  task: DeviceShareTask
  source: string
  askDelete(): void
  showCurrent(): void
}) {
  const { t, i18n } = useTranslation()
  const busy = useRef(false)
  const [working, setWorking] = useState<DeviceShareTaskAction | 'reveal'>()
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; text: string }>()
  const completed = task.state === 'completed'
  const history = shareTaskInHistory(task)
  const total = Number(task.total_bytes)
  const bytes = Number(task.bytes)
  const percent = total > 0 && Number.isFinite(bytes) ? Math.min(100, Math.max(0, Math.floor(100 * bytes / total))) : 0
  const files = task.saved_files ?? []
  const receiving = task.state === 'running' && !task.phase
  const receiveSpeed = task.receive_speed_bps
  const speed = receiveSpeed ?? task.speed_bps ?? 0
  const remaining = receiving && estimatesAvailable
    ? formatShareRemaining(task.remaining_seconds, i18n.resolvedLanguage)
    : undefined
  const name = files.length === 1 ? files[0].name : task.name || t('deviceSharing.transfer')
  const timestamp = history ? task.finished_at || task.created_at : undefined
  const timeLabel = timestamp ? formatDate(timestamp) : ''
  const path = ['connecting', 'reconnecting'].includes(task.state) ? undefined : task.path
  const preference = t(`deviceSharing.policy.${task.transport_policy ?? ''}`, { defaultValue: t('deviceSharing.policy.unknown') })

  async function action(value: DeviceShareTaskAction) {
    if (busy.current) return
    busy.current = true
    setWorking(value)
    setFeedback(undefined)
    const response = await shareResult(() => bridge.taskAction(generation, task.id, value), { uncertainOnDisconnect: true })
    await changed()
    busy.current = false
    setWorking(undefined)
    if (!response.ok) setFeedback({ type: 'error', text: response.uncertain ? t('deviceSharing.resultUnknown') : shareError(t, response.code) })
    else if (history && !shareTaskInHistory(response.value)) showCurrent()
  }

  async function reveal(fileID?: string) {
    if (busy.current) return
    busy.current = true
    setWorking('reveal')
    setFeedback(undefined)
    const response = await shareResult(() => bridge.revealTask(generation, task.id, fileID))
    busy.current = false
    setWorking(undefined)
    if (!response.ok) setFeedback({ type: 'error', text: shareError(t, response.code) })
    else if (!response.value.selected && (fileID || files.length === 1)) {
      setFeedback({ type: 'info', text: t('deviceSharing.savedFolderOpened') })
    }
  }

  const menu: MenuProps['items'] = []
  if (cancellable.has(task.state)) menu.push({
    key: 'cancel', icon: <X size={15} />, danger: true, label: t('deviceSharing.cancelTransfer'), onClick: () => void action('cancel'),
  })
  if (history) menu.push({
    key: 'delete', icon: <Trash2 size={15} />, danger: true, label: t('deviceSharing.deleteRecord'), onClick: askDelete,
  })
  if (completed && files.length > 1) menu.push({ type: 'divider' }, {
    type: 'group', key: 'files', label: t('deviceSharing.openFolder'),
    children: files.map(file => ({
      key: `file:${file.id}`, icon: <File size={14} />, label: <span className={styles.filename} title={file.name}>{file.name}</span>,
      onClick: () => void reveal(file.id),
    })),
  })

  return <li className={styles.row} data-state={task.state}>
    <div className={styles.header}>
      <span className={styles.icon} aria-hidden="true">{completed ? <Check size={17} /> : <ArrowDownToLine size={17} />}</span>
      <div className={styles.identity}>
        <div className={styles.title}>
          <strong title={name}>{name}</strong>
          <span className={styles.status}>{shareTaskState(t, task)}</span>
        </div>
        <div className={styles.meta}>
          <span title={source}>{source}</span>
          {files.length > 1 && <span>{t('deviceSharing.fileCount', { count: files.length })}</span>}
          {history && total > 0 && <span>{formatBytes(total)}</span>}
          {timeLabel && <time dateTime={timestamp}>{timeLabel}</time>}
        </div>
      </div>
      <div className={styles.actions}>
        {completed && <Button size="small" icon={<FolderOpen size={15} />} loading={working === 'reveal'} onClick={() => void reveal()}>
          {t('deviceSharing.openFolder')}
        </Button>}
        {pausable.has(task.state) && <Button size="small" icon={<CirclePause size={15} />} loading={working === 'pause'}
          disabled={!!working && working !== 'pause'} onClick={() => void action('pause')}>{t('deviceSharing.pause')}</Button>}
        {resumable.has(task.state) && <Button size="small" icon={<Play size={15} />} loading={working === 'resume'}
          disabled={!!working && working !== 'resume'} onClick={() => void action('resume')}>
          {t(task.state === 'failed' ? 'deviceSharing.retry' : 'deviceSharing.resume')}
        </Button>}
        {task.state === 'uncertain' && <Button size="small" icon={<RefreshCw size={15} />} loading={working === 'reconcile'}
          onClick={() => void action('reconcile')}>{t('deviceSharing.reconcile')}</Button>}
        {!!menu.length && <ShareOverflowMenu items={menu} disabled={!!working} label={t('deviceSharing.transferActions')} />}
      </div>
    </div>
    {!history && <div className={styles.progress}>
      {total > 0 && <Progress percent={percent} size="small" showInfo={false} aria-label={t('deviceSharing.progress')} />}
      <div className={styles.metrics}>
        {total > 0 && <span>{formatBytes(bytes)} / {formatBytes(total)}</span>}
        {receiving && (receiveSpeed !== undefined || speed > 0) && <span>
          {receiveSpeed === undefined ? `${formatBytes(speed)}/s` : t('deviceSharing.receiveSpeed', { rate: `${formatBytes(speed)}/s` })}
        </span>}
        {remaining && <time className={styles.remaining} dateTime={`PT${task.remaining_seconds}S`}>
          {t('deviceSharing.timeRemaining', { duration: remaining })}
        </time>}
        <SharePathTag path={path} preference={preference} />
      </div>
    </div>}
    {task.error_code && task.state !== 'cancelled' && <div className={styles.reason}>{shareError(t, task.error_code)}</div>}
    {feedback && <FeedbackMessage type={feedback.type} title={feedback.type === 'error' ? t('deviceSharing.operationFailed') : feedback.text}
      description={feedback.type === 'error' ? feedback.text : undefined} duration={5} onClose={() => setFeedback(undefined)} />}
  </li>
}
