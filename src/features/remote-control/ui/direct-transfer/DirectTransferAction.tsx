import { Button, Tooltip } from 'antd'
import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { DirectTransferContext } from '../../model/directTransfer'
import { FileDeliveryIcon } from './FileDeliveryIcon'

export function DirectTransferAction({ compact = false }: { compact?: boolean }) {
  const transfer = useContext(DirectTransferContext)
  const { t } = useTranslation()
  if (!transfer) return null
  const title = t('remoteFileTransfer.title')
  const activityLabel = transfer.activity && t(transfer.activity.transferring ? 'remoteFileTransfer.movingTasks' : 'remoteFileTransfer.activeTasks', { count: transfer.activity.tasks })
  return <Tooltip title={transfer.expanded ? null : activityLabel ? `${title} · ${activityLabel}` : title} trigger={['hover', 'focus']}>
    <Button size={compact ? 'small' : 'middle'} type="text" icon={<FileDeliveryIcon activity={transfer.activity} />}
      aria-label={title} aria-description={activityLabel} aria-haspopup="dialog" aria-expanded={transfer.expanded}
      onClick={transfer.open}>{!compact && <span>{title}</span>}</Button>
  </Tooltip>
}
