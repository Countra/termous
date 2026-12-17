import { Typography } from 'antd'
import { ArrowRight, FolderTree, HardDrive } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MountConfig } from '#entities/mount'
import styles from './MountRoute.module.scss'

export function MountPath({ path, label }: { path: string; label: string }) {
  return <Typography.Text className={styles.path} title={path} copyable={{ text: path }}>
    <span className={styles.value} aria-label={label} dir="rtl"><bdi dir="ltr">{path}</bdi></span>
  </Typography.Text>
}

export function MountProfileRoute({ config }: { config: MountConfig }) {
  const { t } = useTranslation()
  return <div className={styles.summary} data-drive={config.target_os === 'windows'}>
    <span className={styles.location}>
      <FolderTree size={14} aria-hidden="true" />
      <MountPath path={config.source_path || '/'} label={t('mounts.sourceDirectory')} />
    </span>
    <ArrowRight className={styles.arrow} size={13} aria-hidden="true" />
    <span className={styles.location}>
      <HardDrive size={14} aria-hidden="true" />
      <MountPath path={config.mount_point} label={t('mounts.localLocation')} />
    </span>
  </div>
}

export function MountRoute({ config, sourceName }: { config: MountConfig; sourceName: string }) {
  const { t } = useTranslation()
  const remote = t('mounts.sourceDirectory')
  const local = t('mounts.localLocation')
  return <div className={styles.container}>
    <div className={styles.route}>
      <div className={styles.endpoint}>
        <FolderTree size={15} aria-hidden="true" />
        <div className={styles.label}>{remote}<span title={sourceName}>{sourceName}</span></div>
        <MountPath path={config.source_path || '/'} label={remote} />
      </div>
      <ArrowRight className={styles.arrow} size={15} aria-hidden="true" />
      <div className={styles.endpoint}>
        <HardDrive size={15} aria-hidden="true" />
        <div className={styles.label}>{local}</div>
        <MountPath path={config.mount_point} label={local} />
      </div>
    </div>
  </div>
}
