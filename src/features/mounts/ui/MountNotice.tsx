import { ArrowRight, ChevronRight, Folder, HardDrive } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MountInstance } from '#entities/mount'
import styles from './MountNotice.module.scss'

export function MountNoticeTitle({ label, onView }: { label: string; onView: () => void }) {
  const { t } = useTranslation()
  return <div className={styles.heading}>
    <span>{label}</span>
    <button type="button" onClick={onView}>{t('mounts.viewMounts')}<ChevronRight size={13} aria-hidden="true" /></button>
  </div>
}

export function MountNoticeRoute({ instance }: { instance: MountInstance }) {
  const { t } = useTranslation()
  const remote = instance.source_path || '/'
  const local = instance.mount_point
  if (!local) return instance.name
  return <div className={styles.route}>
    <span title={`${instance.name} · ${remote}`}><Folder size={13} aria-hidden="true" />
      <span aria-label={t('mounts.sourceDirectory')} dir="rtl"><bdi dir="ltr">{remote === '/' ? instance.name : remote}</bdi></span>
    </span>
    <ArrowRight size={14} aria-hidden="true" />
    <span title={local}><HardDrive size={13} aria-hidden="true" />
      <span aria-label={t('mounts.localLocation')} dir="rtl"><bdi dir="ltr">{local}</bdi></span>
    </span>
  </div>
}
