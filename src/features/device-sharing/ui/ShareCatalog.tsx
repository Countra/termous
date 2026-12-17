import { Button, Progress, Spin } from 'antd'
import type { MenuProps } from 'antd'
import { ArrowLeft, FileText, Files, Inbox, Laptop, Pencil, Plus, Send, ShieldCheck, XCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { DeviceShareItem, DeviceShareView, DeviceSharingBridge } from '#common/contracts'
import { formatBytes, formatDate } from '#shared/format'
import { shareError, shareItemKey, sharePathKind, shareTaskActive, shareTaskState } from '../model/presentation'
import { ShareOverflowMenu } from './ShareOverflowMenu'
import { ShareItemDetail } from './ShareItemDetail'
import { SharePathTag } from './SharePathTag'
import surface from './DeviceSharing.module.scss'
import styles from './ShareCatalog.module.scss'

export type CatalogTab = 'received' | 'published'
export type ShareManageAction = 'edit' | 'revoke'

interface Props {
  tab: CatalogTab
  view: DeviceShareView
  bridge: DeviceSharingBridge
  generation: string
  selected?: string
  syncing?: boolean
  onSelect(key?: string): void
  onCreate(): void
  onManage(action: ShareManageAction, item: DeviceShareItem): void
  onDownload(started: boolean): void
  onRefresh(): void
}

export function ShareCatalog({ tab, view, bridge, generation, selected, syncing, onSelect, onCreate, onManage, onDownload, onRefresh }: Props) {
  const { t } = useTranslation()
  const own = tab === 'published'
  const entries = view[tab] ?? []
  const item = entries.find(entry => shareItemKey(entry) === selected)
  const peers = new Map(view.peers?.map(peer => [peer.id, peer]))
  const activeTasks = view.tasks?.filter(shareTaskActive)

  const menuItems = (entry: DeviceShareItem): NonNullable<MenuProps['items']> => [
    { key: 'edit', label: t('deviceSharing.editShare'), icon: <Pencil size={15} />, onClick: () => onManage('edit', entry) },
    { type: 'divider' },
    { key: 'revoke', label: t('deviceSharing.revoke'), icon: <XCircle size={15} />, danger: true, onClick: () => onManage('revoke', entry) },
  ]

  function status(entry: DeviceShareItem): { label?: string; path?: string } {
    if (own && entry.preparation) {
      const progress = entry.preparation
      const label = t(`deviceSharing.preparation.${progress.phase}`)
      return { label: progress.phase === 'checking' && Number(progress.prepared_bytes) > 0
        ? `${label} · ${formatBytes(Number(progress.prepared_bytes))}`
        : label }
    }
    if (own) return { label: entry.state === 'ready' ? undefined : t(`deviceSharing.shareStates.${entry.state}`, { defaultValue: '' }) }
    if (entry.state === 'syncing') return { label: t('deviceSharing.syncing') }
    const peer = peers.get(entry.source_id)
    const task = activeTasks?.find(task => task.source_id === entry.source_id && task.share_id === entry.id)
    if (entry.state === 'source_offline' || task?.error_code === 'share_source_offline' || peer && peer.online !== 'online') {
      return { label: t('deviceSharing.sourceOffline') }
    }
    if (task && ['connecting', 'reconnecting', 'waiting_resources'].includes(task.state)) return { label: shareTaskState(t, task) }
    const path = task?.path || peer?.path
    return { path: sharePathKind(path) === 'pending' ? undefined : path }
  }

  const itemStatus = item && status(item)
  const progress = item?.preparation
  const total = Number(progress?.total_bytes)

  if (!own && !entries.length && syncing) return <div className={surface['empty-state']} role="status">
    <Spin size="small" />{t('deviceSharing.syncing')}
  </div>
  if (!entries.length) return <div className={surface['empty-state']}>
    {own ? <Send size={27} aria-hidden="true" /> : <Inbox size={27} aria-hidden="true" />}
    <strong>{t(own ? 'deviceSharing.emptyPublished' : 'deviceSharing.emptyReceived')}</strong>
    <p>{t(own ? 'deviceSharing.emptyPublishedHint' : 'deviceSharing.emptyReceivedHint')}</p>
    {own && <Button icon={<Plus size={15} />} onClick={onCreate}>{t('deviceSharing.newShare')}</Button>}
  </div>

  return <div className={styles.catalog} data-detail={!!item}>
    <aside className={styles.sidebar}>
      <div className={styles['list-heading']}>{t('deviceSharing.itemCount', { count: entries.length })}</div>
      <ul className={styles.entries} aria-label={t(own ? 'deviceSharing.publishedTab' : 'deviceSharing.receivedTab')}>
        {entries.map(entry => {
          const source = !own && (peers.get(entry.source_id)?.name || entry.source_id)
          const { label, path } = status(entry)
          const Icon = entry.kind === 'text' ? FileText : Files
          const type = entry.kind === 'text' ? t('deviceSharing.text') : t('deviceSharing.fileCount', { count: entry.count })
          const detail = [source, type, !label && !path && formatBytes(Number(entry.size))].filter(Boolean).join(' · ')
          return <li className={styles.entry} data-selected={entry === item} key={shareItemKey(entry)}>
            <button type="button" className={styles['entry-main']} aria-pressed={entry === item} onClick={() => onSelect(shareItemKey(entry))}>
              <span className={styles.icon} data-kind={entry.kind}><Icon size={18} aria-hidden="true" /></span>
              <span className={styles['entry-copy']}>
                <strong title={entry.title}>{entry.title}</strong>
                <span className={styles['entry-meta']}>
                  <small title={detail}>{detail}</small>
                  {label && <small className={styles['entry-status']} title={label}>{label}</small>}
                  {path && <SharePathTag path={path} />}
                </span>
              </span>
            </button>
            {own && <ShareOverflowMenu label={t('deviceSharing.shareActions')} items={menuItems(entry)} />}
          </li>
        })}
      </ul>
    </aside>
    {item ? <section className={styles.detail} aria-label={item.title}>
      <div className={styles['detail-header']}>
        <Button type="text" className={styles.back} icon={<ArrowLeft size={16} />} onClick={() => onSelect()}>
          {t('deviceSharing.backToList')}
        </Button>
        <div className={styles['detail-title']}>
          <span className={styles.icon} data-kind={item.kind}>
            {item.kind === 'text' ? <FileText size={20} aria-hidden="true" /> : <Files size={20} aria-hidden="true" />}
          </span>
          <h3 title={item.title}>{item.title}</h3>
          {own && <ShareOverflowMenu label={t('deviceSharing.shareActions')} items={menuItems(item)} />}
        </div>
        <div className={styles.metadata}>
          {!own && <span><Laptop size={14} aria-hidden="true" />{peers.get(item.source_id)?.name || item.source_id}</span>}
          {!own && itemStatus?.label && <span>{itemStatus.label}</span>}
          {!own && itemStatus?.path && <SharePathTag path={itemStatus.path} />}
          {own && item.audience && <span><ShieldCheck size={14} aria-hidden="true" />{item.audience.all
            ? t('deviceSharing.allDevices') : t('deviceSharing.audienceCount', { count: item.audience.device_ids?.length ?? 0 })}</span>}
          <span>{t('deviceSharing.expiresAt', { time: formatDate(item.expires_at) })}</span>
        </div>
      </div>
      {item.error_code && <p className={surface.error} role="status">{shareError(t, item.error_code)}</p>}
      {item.state === 'ready' || !own && !item.state
        ? <ShareItemDetail key={`${shareItemKey(item)}/${item.version}`} bridge={bridge} generation={generation} item={item}
          published={own} onDownload={onDownload} onRefreshCatalog={onRefresh}
          onEdit={own ? () => onManage('edit', item) : undefined} />
        : !item.error_code && <div className={styles.content} role="status">
          <p className={surface.muted}>{itemStatus?.label}</p>
          {progress && total > 0 && <Progress size="small" showInfo={false}
            aria-label={t('deviceSharing.preparation.checking')} percent={Math.min(100, 100 * Number(progress.prepared_bytes) / total)} />}
        </div>}
    </section> : <div className={styles.placeholder}><Files size={25} aria-hidden="true" />{t('deviceSharing.selectItem')}</div>}
  </div>
}
