import { Segmented } from 'antd'
import { Cpu, MemoryStick } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { MonitorSnapshot } from '#entities/observability'
import { EChartView } from '#shared/charts'
import { formatBytes } from '#shared/format'
import type { ThemeMode } from '#shared/theme'
import type { ObservabilitySessionContext } from '../model/contracts'
import { monitorCapabilities } from '#entities/session'
import type { MonitorTrendSample } from '../model/useSessionMonitor'
import { monitorTrendOption } from './monitorChartOptions'
import { clampPercent, formatPercent } from './monitorFormat'
import styles from './SystemMonitorPanel.module.scss'

export type CPUView = 'overall' | 'cores'

interface MonitorResourcesProps {
  session: ObservabilitySessionContext
  sample: MonitorSnapshot
  history: MonitorTrendSample[]
  theme: ThemeMode
  cpuView: CPUView
  onCPUViewChange: (view: CPUView) => void
}

export function MonitorResources({ session, sample, history, theme, cpuView, onCPUViewChange }: MonitorResourcesProps) {
  const { t, i18n } = useTranslation()
  const { cpu, memory } = sample
  const load = cpu.load_average
  const locale = i18n.language
  const cpuLabel = t('workbench.systemMonitor.cpu')
  const cpuOption = useMemo(() => monitorTrendOption(
    history,
    [{ label: cpuLabel, value: (point) => point.cpuPercent }],
    theme,
    locale,
    'percent',
  ), [cpuLabel, history, locale, theme])
  const capabilities = monitorCapabilities(session.ssh_runtime, sample.platform)
  const cpuReady = sample.status === 'ready' && !sample.cpu_unavailable
  const hasCPUHistory = history.some((item) => item.cpuPercent !== null)
  const inventory = session.linux_system_info
  const coreCount = session.system_info?.logical_processors || session.windows_system_info?.logical_processors || inventory?.cpu_cores || cpu.cores.length
  const frequency = inventory?.cpu_frequency_mhz

  return (
    <div className={styles['resource-summary']}>
      <section className={styles['resource-section']} aria-label={cpuLabel}>
        <header className={styles['metric-heading']}>
          <h4><Cpu size={15} aria-hidden="true" />{cpuLabel}</h4>
          {capabilities.cpu_cores && <Segmented<CPUView>
            size="small"
            aria-label={t('workbench.systemMonitor.cpuViewMode')}
            value={cpuView}
            options={[
              { value: 'overall', label: t('workbench.systemMonitor.cpuOverall') },
              { value: 'cores', label: t('workbench.systemMonitor.cpuCores') },
            ]}
            onChange={onCPUViewChange}
          />}
        </header>
        <div className={styles['resource-reading']}>
          <strong>{cpuReady ? <>{formatPercent(cpu.usage_percent)}<small>%</small></> : '—'}</strong>
          <span>
            {[
              coreCount ? t('workbench.systemMonitor.cpuCoreCount', { count: coreCount }) : '',
              frequency ? `${Math.round(frequency)} MHz` : '',
            ].filter(Boolean).join(' · ')}
          </span>
        </div>
        {capabilities.cpu_cores && cpuView === 'cores' ? (
          cpu.cores.length > 0 ? (
            <ul className={styles['cpu-core-list']} tabIndex={0} aria-label={t('workbench.systemMonitor.cpuCores')}>
              {cpu.cores.map((core) => (
                <li className={styles['cpu-core-row']} key={core.name}>
                  <span>{core.name.replace(/^cpu(\d+)$/i, 'CPU $1')}</span>
                  <div className={styles.meter} aria-hidden="true"><i style={{ width: `${clampPercent(core.usage_percent)}%` }} /></div>
                  <strong>{formatPercent(core.usage_percent)}%</strong>
                </li>
              ))}
            </ul>
          ) : (
            <div className={styles['cpu-state']}>
              {t(sample.status === 'warming' ? 'workbench.systemMonitor.baseline' : 'workbench.systemMonitor.cpuCoresUnavailable')}
            </div>
          )
        ) : hasCPUHistory ? (
          <EChartView className={`${styles['time-chart']} ${styles['cpu-chart']}`} theme={theme} option={cpuOption} />
        ) : (
          <div className={styles['cpu-state']}>{t(sample.cpu_unavailable ? 'workbench.systemMonitor.cpuUnavailable' : 'workbench.systemMonitor.baseline')}</div>
        )}
        {capabilities.load_average && <div className={styles['load-average']}>
          <span>{t('workbench.systemMonitor.loadAverage')}</span>
          <dl className={styles['metric-facts']}>
            <div><dt>{t('workbench.systemMonitor.loadOneMinute')}</dt><dd>{load?.one_minute.toFixed(2) ?? '—'}</dd></div>
            <div><dt>{t('workbench.systemMonitor.loadFiveMinutes')}</dt><dd>{load?.five_minutes.toFixed(2) ?? '—'}</dd></div>
            <div><dt>{t('workbench.systemMonitor.loadFifteenMinutes')}</dt><dd>{load?.fifteen_minutes.toFixed(2) ?? '—'}</dd></div>
          </dl>
        </div>}
      </section>
      <section className={styles['resource-section']} aria-label={t('workbench.systemMonitor.memory')}>
        <header className={styles['metric-heading']}>
          <h4><MemoryStick size={15} aria-hidden="true" />{t('workbench.systemMonitor.memory')}</h4>
        </header>
        <div className={styles['resource-reading']}>
          <strong>{formatPercent(memory.used_percent)}<small>%</small></strong>
          <span>{formatBytes(memory.used_bytes)} / {formatBytes(memory.total_bytes)}</span>
        </div>
        <div className={`${styles.meter} ${styles['memory-meter']}`} aria-hidden="true">
          <i style={{ width: `${clampPercent(memory.used_percent)}%` }} />
        </div>
        <dl className={styles['metric-facts']}>
          <div><dt>{t('workbench.systemMonitor.available')}</dt><dd>{formatBytes(memory.available_bytes)}</dd></div>
          {capabilities.swap && <div>
            <dt>{t('workbench.systemMonitor.swap')}</dt>
            <dd>{memory.swap_total_bytes > 0 ? `${formatBytes(memory.swap_used_bytes)} / ${formatBytes(memory.swap_total_bytes)}` : '—'}</dd>
          </div>}
        </dl>
      </section>
    </div>
  )
}
