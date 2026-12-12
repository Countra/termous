import { Tooltip } from 'antd'
import { ArrowDown, ArrowUp, Database, Network } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { LinuxMonitorDiskIO, LinuxMonitorNetwork } from '#entities/observability'
import { EChartView } from '#shared/charts'
import { formatBytes } from '#shared/format'
import type { ThemeMode } from '#shared/theme'
import { SelectControl } from '#shared/ui'
import type { MonitorTrendSample } from '../model/useSessionMonitor'
import { monitorTrendOption } from './monitorChartOptions'
import { formatPercent, formatRate } from './monitorFormat'
import { monitorSelectProps } from './monitorSelect'
import styles from './SystemMonitorPanel.module.scss'

interface ThroughputProps {
  history: MonitorTrendSample[]
  theme: ThemeMode
  preferredName: string | undefined
  onSelect: (name: string) => void
}

interface NetworkMonitorProps extends ThroughputProps {
  networks: LinuxMonitorNetwork[]
  defaultRouteInterface?: string
  warming: boolean
  totals: ReadonlyMap<string, { rxBytes: number; txBytes: number }>
}

interface DiskIOMonitorProps extends ThroughputProps {
  diskIO: LinuxMonitorDiskIO
}

interface Rate {
  label: string
  icon?: ReactNode
  value: number | null
  detail?: string
}

function Rates({ first, second }: { first: Rate; second: Rate }) {
  return (
    <dl className={styles.rates}>
      {[first, second].map((rate) => (
        <div key={rate.label}>
          <dt>{rate.icon}{rate.label}</dt>
          <dd>{formatRate(rate.value)}</dd>
          {rate.detail ? <dd>{rate.detail}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

function DeviceSelect({
  label,
  name,
  placeholder,
  devices,
  onSelect,
}: {
  label: string
  name?: string
  placeholder?: string
  devices: { name: string }[]
  onSelect: (name: string) => void
}) {
  if (devices.length === 1 && name) {
    return <span className={styles['device-label']} title={name}>{name}</span>
  }
  return (
    <SelectControl<string>
      {...monitorSelectProps}
      className={styles['device-select']}
      popupMatchSelectWidth={false}
      aria-label={label}
      value={name ?? null}
      placeholder={placeholder}
      options={devices.map((device) => ({ label: device.name, value: device.name }))}
      onChange={onSelect}
    />
  )
}

// 默认路由缺失时，优先常见的物理网卡或聚合接口命名。
const uplinkName = /^(?:(?:eth|em|wlan|wwan|wan|bond|team)\d|(?:en|wl|ww)(?:[ops]\d|x[\da-f]{12})|p\d+p\d)/i

function selectMonitorNetwork(networks: LinuxMonitorNetwork[], preferredName?: string, defaultRouteInterface?: string) {
  const manual = networks.find((network) => network.name === preferredName)
  if (manual) return manual

  const candidates = networks.filter((network) => !network.is_loopback && network.name !== 'lo')
  return candidates.find((network) => network.name === defaultRouteInterface)
    ?? candidates.find((network) => uplinkName.test(network.name))
    ?? candidates[0]
}

export function MonitorNetwork({
  networks, defaultRouteInterface, warming, totals, preferredName, onSelect, history, theme,
}: NetworkMonitorProps) {
  const { t, i18n } = useTranslation()
  const device = selectMonitorNetwork(networks, preferredName, defaultRouteInterface)
  const waiting = warming || device?.warming
  const name = device?.name
  const total = name ? totals.get(name) : undefined
  const download = t('workbench.systemMonitor.download')
  const upload = t('workbench.systemMonitor.upload')
  const locale = i18n.language
  const option = useMemo(() => monitorTrendOption(
    history,
    [
      { label: download, value: (point) => point.networks.find((network) => network.name === name)?.rxRate },
      { label: upload, value: (point) => point.networks.find((network) => network.name === name)?.txRate },
    ],
    theme,
    locale,
    'rate',
  ), [download, history, locale, name, theme, upload])
  const label = t('workbench.systemMonitor.network')

  return (
    <section className={styles['metric-card']} aria-label={label}>
      <header className={styles['metric-heading']}>
        <h4><Network size={15} aria-hidden="true" />{label}</h4>
        {networks.length > 0 ? (
          <DeviceSelect
            label={t('workbench.systemMonitor.networkDevice')}
            name={name}
            placeholder={t('workbench.systemMonitor.chooseNetwork')}
            devices={networks}
            onSelect={onSelect}
          />
        ) : null}
      </header>
      {device ? (
        <>
          <Rates
            first={{ label: download, icon: <ArrowDown size={12} aria-hidden="true" />, value: waiting ? null : device.rx_bytes_per_sec, detail: t('workbench.systemMonitor.networkTotal', { value: formatBytes(total?.rxBytes ?? 0) }) }}
            second={{ label: upload, icon: <ArrowUp size={12} aria-hidden="true" />, value: waiting ? null : device.tx_bytes_per_sec, detail: t('workbench.systemMonitor.networkTotal', { value: formatBytes(total?.txBytes ?? 0) }) }}
          />
          <EChartView className={styles['time-chart']} theme={theme} option={option} />
        </>
      ) : (
        <p className={styles['metric-state']}>
          {t(networks.length > 0 ? 'workbench.systemMonitor.onlyLoopback' : 'workbench.systemMonitor.noNetworks')}
        </p>
      )}
    </section>
  )
}

export function MonitorDiskIO({ diskIO, preferredName, onSelect, history, theme }: DiskIOMonitorProps) {
  const { t, i18n } = useTranslation()
  const device = diskIO.devices.find((item) => item.name === preferredName) ?? diskIO.devices[0]
  const name = device?.name
  const read = t('workbench.systemMonitor.diskRead')
  const write = t('workbench.systemMonitor.diskWrite')
  const locale = i18n.language
  const option = useMemo(() => monitorTrendOption(
    history,
    [
      { label: read, value: (point) => point.devices.find((item) => item.name === name)?.readRate },
      { label: write, value: (point) => point.devices.find((item) => item.name === name)?.writeRate },
    ],
    theme,
    locale,
    'rate',
  ), [history, locale, name, read, theme, write])
  const label = t('workbench.systemMonitor.diskIO')
  const warming = diskIO.status === 'warming' || device?.warming

  return (
    <section className={styles['metric-card']} aria-label={label}>
      <header className={styles['metric-heading']}>
        <h4><Database size={15} aria-hidden="true" />{label}</h4>
        {device ? <DeviceSelect label={t('workbench.systemMonitor.diskDevice')} name={device.name} devices={diskIO.devices} onSelect={onSelect} /> : null}
      </header>
      {device ? (
        <>
          <Rates
            first={{ label: read, value: warming ? null : device.read_bytes_per_sec }}
            second={{ label: write, value: warming ? null : device.write_bytes_per_sec }}
          />
          <EChartView className={styles['time-chart']} theme={theme} option={option} />
          {warming ? <p className={styles['metric-state']}>{t('workbench.systemMonitor.baseline')}</p> : !diskIO.throughput_only && (
            <dl className={styles['disk-facts']}>
              <div>
                <dt>{t('workbench.systemMonitor.diskIOPS')}</dt>
                <dd>{t('workbench.systemMonitor.diskIOPSValue', { read: formatMetric(device.read_iops), write: formatMetric(device.write_iops) })}</dd>
              </div>
              <div>
                <dt>{t('workbench.systemMonitor.diskLatency')}</dt>
                <dd>{t('workbench.systemMonitor.diskLatencyValue', { read: formatMetric(device.read_latency_ms), write: formatMetric(device.write_latency_ms) })}</dd>
              </div>
              <div>
                <dt><Tooltip title={t('workbench.systemMonitor.diskBusyHint')}>{t('workbench.systemMonitor.diskBusy')}</Tooltip></dt>
                <dd>{formatPercent(device.busy_percent)}%</dd>
              </div>
              <div>
                <dt>{t('workbench.systemMonitor.diskInFlight')}</dt>
                <dd>{device.in_flight}</dd>
              </div>
            </dl>
          )}
        </>
      ) : (
        <p className={styles['metric-state']}>
          {t(warming ? 'workbench.systemMonitor.baseline' : 'workbench.systemMonitor.diskIOUnsupported')}
        </p>
      )}
    </section>
  )
}

function formatMetric(value: number) {
  return value === 0 || value >= 100 ? value.toFixed(0) : value.toFixed(1)
}
