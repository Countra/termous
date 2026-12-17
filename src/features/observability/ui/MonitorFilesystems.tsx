import { Tooltip } from 'antd'
import { HardDrive } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { LinuxMonitorDisk } from '#entities/observability'
import { formatBytes } from '#shared/format'
import { clampPercent, formatPercent } from './monitorFormat'
import styles from './SystemMonitorPanel.module.scss'

export function MonitorFilesystems({ disks }: { disks: LinuxMonitorDisk[] }) {
  const { t } = useTranslation()
  const label = t('workbench.systemMonitor.disk')
  return (
    <section className={styles['metric-card']} aria-label={label}>
      <header className={styles['metric-heading']}>
        <h4><HardDrive size={15} aria-hidden="true" />{label}</h4>
        <span className={styles['context-label']}>{t('workbench.systemMonitor.partitionCount', { count: disks.length })}</span>
      </header>
      {disks.length === 0 ? (
        <p className={styles['metric-state']}>{t('workbench.systemMonitor.noPartitions')}</p>
      ) : (
        <ul className={styles['filesystem-list']} aria-label={label}>
          {disks.map((disk) => (
            <li key={`${disk.filesystem}-${disk.mountpoint}`} className={styles['filesystem-row']} data-severity={disk.severity}>
              <div className={styles['filesystem-heading']}>
                <Tooltip title={`${disk.mountpoint} · ${disk.filesystem} · ${disk.type}`} placement="topLeft">
                  <div className={styles['filesystem-name']}>
                    <strong>{disk.mountpoint}</strong>
                    <span>{disk.filesystem} · {disk.type}</span>
                  </div>
                </Tooltip>
                <strong className={styles['filesystem-reading']}>{formatPercent(disk.used_percent)}%</strong>
              </div>
              <div className={styles.meter} aria-hidden="true"><i style={{ width: `${clampPercent(disk.used_percent)}%` }} /></div>
              <dl className={styles['metric-facts']}>
                <div><dt>{t('workbench.systemMonitor.diskUsed')}</dt><dd>{formatBytes(disk.used_bytes)}</dd></div>
                <div><dt>{t('workbench.systemMonitor.diskAvailable')}</dt><dd>{formatBytes(disk.available_bytes)}</dd></div>
                <div><dt>{t('workbench.systemMonitor.diskTotal')}</dt><dd>{formatBytes(disk.total_bytes)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
