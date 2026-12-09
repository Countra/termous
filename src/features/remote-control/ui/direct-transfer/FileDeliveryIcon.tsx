import { ArrowUpDown, FolderInput } from 'lucide-react'
import type { RemoteTransferActivity } from '#common/contracts'
import styles from './FileDeliveryIcon.module.scss'

export function FileDeliveryIcon({ activity, size = 17 }: { activity?: RemoteTransferActivity; size?: number }) {
  return <span className={styles.icon} data-phase={activity?.transferring ? 'moving' : activity ? 'queued' : undefined} aria-hidden="true">
    <FolderInput size={size} strokeWidth={1.8} />
    {activity && <span className={styles.indicator}>{activity.transferring && <ArrowUpDown size={8} strokeWidth={2.4} />}</span>}
  </span>
}
