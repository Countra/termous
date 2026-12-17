import { Popover } from 'antd'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Monitor, Network, Smartphone } from 'lucide-react'
import { useId, useRef, useState, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeviceShareConnectionStatus, DeviceShareRates } from '#common/contracts'
import { formatBytes } from '#shared/format'
import { termousPopupProps } from '#shared/ui'
import { shareConnectionPhase } from '../model/presentation'
import { SharePathTag } from './SharePathTag'
import styles from './ShareConnections.module.scss'

const cardClassNames = {
  root: `${termousPopupProps.classNames.root} ${styles.popup}`,
  container: `${termousPopupProps.classNames.container} ${styles.surface}`,
}

function ConnectionRates({ rates }: { rates?: DeviceShareRates }) {
  const { t } = useTranslation()
  const upload = rates?.upload_bytes_per_second
  const download = rates?.download_bytes_per_second
  return <span className={styles.rates}>
    <span className={styles.rate} data-moving={upload !== undefined && upload > 0}>
      <ArrowUp size={13} aria-hidden="true" />
      <span>{t('deviceSharing.connection.upload')}</span>
      <strong>{upload === undefined ? '—' : `${formatBytes(upload)}/s`}</strong>
    </span>
    <span className={styles.rate} data-moving={download !== undefined && download > 0}>
      <ArrowDown size={13} aria-hidden="true" />
      <span>{t('deviceSharing.connection.download')}</span>
      <strong>{download === undefined ? '—' : `${formatBytes(download)}/s`}</strong>
    </span>
  </span>
}

export function ShareConnectionHint({ status }: { status: DeviceShareConnectionStatus }) {
  const { t } = useTranslation()
  return <span className={styles.hint}>
    <span className={styles['hint-heading']}>
      <strong>{t('deviceSharing.title')}</strong>
      <span>{t(`deviceSharing.connection.state.${shareConnectionPhase(status)}`)}</span>
    </span>
    <ConnectionRates rates={status} />
  </span>
}

export function ShareConnections({ status }: { status?: DeviceShareConnectionStatus }) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<'hover' | 'pinned'>()
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLElement>(null)
  const focusOnOpen = useRef(false)
  const phase = shareConnectionPhase(status)
  const TriggerIcon = phase === 'transferring' ? ArrowUpDown : Network
  const title = t('deviceSharing.connection.title')

  function focusCard() {
    if (!focusOnOpen.current || !card.current) return
    card.current.focus({ preventScroll: true })
    focusOnOpen.current = false
  }

  function changeOpen(next: boolean) {
    if (next) {
      setMode(current => current ?? 'hover')
      return
    }
    focusOnOpen.current = false
    if (card.current?.contains(card.current.ownerDocument.activeElement)) {
      trigger.current?.focus({ preventScroll: true })
    }
    setMode(undefined)
  }

  return <Popover open={!!mode} trigger={mode === 'pinned' ? 'click' : 'hover'}
    placement="bottomRight" arrow={false} classNames={cardClassNames} destroyOnHidden
    align={{ overflow: { shiftX: true, adjustY: true } }}
    mouseEnterDelay={0.22} mouseLeaveDelay={0.2}
    // 浮层位于弹窗焦点范围内，并避开正文滚动容器的裁剪。
    getPopupContainer={node => node.closest<HTMLElement>('[role="dialog"]') ?? node.ownerDocument.body}
    onOpenChange={changeOpen} afterOpenChange={visible => { if (visible) focusCard() }}
    content={<ConnectionCard status={status} id={id} cardRef={card} />}>
    <button type="button" ref={trigger} className={styles.trigger} data-phase={phase}
      aria-label={title} aria-description={t(`deviceSharing.connection.state.${phase}`)}
      aria-expanded={!!mode} aria-controls={mode ? id : undefined}
      onClick={event => {
        if (mode === 'pinned') return
        focusOnOpen.current = event.detail === 0
        setMode('pinned')
        if (mode === 'hover') focusCard()
      }}>
      <TriggerIcon size={16} aria-hidden="true" />
      <span className={styles['trigger-label']}>{title}</span>
      <ChevronDown size={12} className={styles.chevron} aria-hidden="true" />
    </button>
  </Popover>
}

function ConnectionCard({ status, id, cardRef }: {
  status?: DeviceShareConnectionStatus
  id: string
  cardRef: Ref<HTMLElement>
}) {
  const { t } = useTranslation()
  const connections = status?.connections ?? []
  const phase = shareConnectionPhase(status)
  const title = t('deviceSharing.connection.title')
  return <section id={id} ref={cardRef} className={styles.card} data-phase={phase} tabIndex={-1} aria-label={title}>
    <header className={styles.header}>
      <div className={styles.heading}>
        <strong>{title}</strong>
        <span aria-live="polite" className={styles.state}>{t(`deviceSharing.connection.state.${phase}`)}</span>
      </div>
      {connections.length > 0 && <span className={styles.count}>{t('deviceSharing.connection.count', { count: connections.length })}</span>}
    </header>
    <div className={styles.totals}><ConnectionRates rates={status} /></div>
    {connections.length > 0 && <ul className={styles.connections}>
      {connections.map(connection => {
        const Icon = connection.platform === 'android' ? Smartphone : Monitor
        const name = connection.device_name || t('deviceSharing.connection.device', { id: connection.device_id.slice(-6) })
        return <li key={connection.device_id}>
          <span className={styles.device}>
            <Icon size={15} aria-hidden="true" />
            <strong title={name}>{name}</strong>
            {connection.state === 'connected'
              ? <SharePathTag path={connection.path} />
              : <span className={styles.state}>{t(`deviceSharing.connection.state.${connection.state}`)}</span>}
          </span>
          <ConnectionRates rates={connection.state === 'connected' ? connection : undefined} />
        </li>
      })}
    </ul>}
  </section>
}
