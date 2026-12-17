import { Tooltip } from 'antd'
import { AppWindow, Eye, MousePointer2, ScanSearch } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { remoteConnectionKey, type RemoteConnectionStatusRow } from '#common/contracts'
import { RemoteConnectionDeviceDetails, type DeviceDetailsMode } from './RemoteConnectionDeviceDetails'
import { RemoteConnectionStopAction } from './RemoteConnectionStopAction'
import { FileDeliveryIcon } from './direct-transfer/FileDeliveryIcon'
import styles from './RemoteConnectionRow.module.scss'

interface Props {
  row: RemoteConnectionStatusRow
  active: boolean
  busy: boolean
  confirming: boolean
  hoverEnabled: boolean
  stopDisabled: boolean
  details?: DeviceDetailsMode
  onDetailsChange(mode?: DeviceDetailsMode): void
  onView(name: string): void
  onTransfer?(name: string): void
  onStop(name: string): void
  onConfirmChange(open: boolean): void
}

export function RemoteConnectionRow({
  row, active, busy, confirming, hoverEnabled, stopDisabled, details, onDetailsChange, onView, onTransfer, onStop, onConfirmChange,
}: Props) {
  const { t } = useTranslation()
  const { device, direction } = row
  const label = device.name?.trim()
  // 目录尚未返回名称时，标识仍只在详情卡中展示。
  const name = label && label !== device.id ? label : t('remoteConnections.unknownDevice')
  const platform = device.platform ? t(`remoteConnections.platforms.${device.platform}`, { defaultValue: device.platform }) : undefined
  const key = remoteConnectionKey(row)
  const phase = busy ? row.phase === 'connecting' ? 'canceling' : 'closing' : row.phase
  const canAct = active && !busy && row.phase !== 'closing'
  const activity = canAct && (row.controlling ? 'controlling' : row.viewing ? 'viewing' : undefined)
  const Activity = activity === 'controlling' ? MousePointer2 : Eye
  const showView = row.can_focus || direction === 'inbound' && !!row.connection_id
  const viewLabel = t(direction === 'outbound' ? 'remoteConnections.showWindow' : row.desktop_access ? 'remoteConnections.viewAccess' : 'remoteConnections.locateDevice')
  const ViewIcon = direction === 'outbound' ? AppWindow : ScanSearch
  const transfer = active && !busy ? row.transfer_activity : undefined
  const transferTitle = t('remoteFileTransfer.title')
  const transferLabel = transfer && t(transfer.transferring ? 'remoteFileTransfer.movingTasks' : 'remoteFileTransfer.activeTasks', { count: transfer.tasks })
  const transferHint = transferLabel ? `${transferTitle} · ${transferLabel}` : transferTitle

  return <RemoteConnectionDeviceDetails connectionKey={key} rowClassName={styles.row}
    device={device} name={name} platform={platform} hoverEnabled={hoverEnabled} confirming={confirming}
    mode={details} onModeChange={onDetailsChange}
    caption={(platform || activity) && <span className={styles.caption}>
      {platform && <span>{platform}</span>}
      {activity && <span className={styles.activity}>
        <Activity size={12} strokeWidth={1.8} aria-hidden="true" />{t(`remoteConnections.${activity}`)}
      </span>}
    </span>}>
    <div className={styles.commands}>
      <span className={styles.phase} data-phase={phase} data-live={active}>{t(`remoteConnections.${phase}`)}</span>
      {(showView || row.phase !== 'closing') && <div className={styles.actions}>
        {(onTransfer || transfer) && <Tooltip title={hoverEnabled ? transferHint : null} trigger={['hover', 'focus']}>
          {onTransfer ? <button type="button" className={styles.action} aria-label={`${transferTitle} · ${name}`}
            aria-description={transferLabel} aria-haspopup="dialog" disabled={!canAct} onClick={() => onTransfer(name)}>
            <FileDeliveryIcon size={16} activity={transfer} />
          </button> : <span className={styles['transfer-indicator']} role="img" aria-label={transferHint}>
            <FileDeliveryIcon size={16} activity={transfer} />
          </span>}
        </Tooltip>}
        {showView && <Tooltip title={canAct && hoverEnabled ? viewLabel : null} placement="top">
          <button type="button" className={styles.action} aria-label={`${viewLabel} · ${name}`} disabled={!canAct} onClick={() => onView(name)}>
            <ViewIcon size={15} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </Tooltip>}
        {row.phase !== 'closing' && <RemoteConnectionStopAction name={name} connecting={row.phase === 'connecting'}
          disabled={!canAct || stopDisabled} busy={busy} open={confirming} showTooltip={hoverEnabled}
          onOpenChange={onConfirmChange} onStop={() => onStop(name)} />}
      </div>}
    </div>
  </RemoteConnectionDeviceDetails>
}
