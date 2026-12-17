import { Button, Tooltip } from 'antd'
import { Activity, CircleAlert, Pause, Play, RotateCw } from 'lucide-react'
import { memo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { ThemeMode } from '#shared/theme'
import { SelectControl, WorkspaceEmptyState } from '#shared/ui'
import { observationSessionKey, type ObservabilityReader, type ObservabilitySessionContext } from '../model/contracts'
import { useSessionMonitor } from '../model/useSessionMonitor'
import { monitorCapabilities, supportsSessionTool } from '#entities/session'
import { MonitorFilesystems } from './MonitorFilesystems'
import { MonitorResources, type CPUView } from './MonitorResources'
import { MonitorDiskIO, MonitorNetwork } from './MonitorThroughput'
import { formatTime } from './monitorFormat'
import { monitorSelectProps } from './monitorSelect'
import styles from './SystemMonitorPanel.module.scss'

export interface SystemMonitorPanelProps {
  slot: HTMLDivElement | null
  api: ObservabilityReader
  sessions: readonly ObservabilitySessionContext[]
  activeSessionId?: string
  visible: boolean
  suspended?: boolean
  theme: ThemeMode
  inventoryRequesting: boolean
  inventoryRequestError: string
  onRetryInventory: () => void
}

const intervalOptions = [2, 5, 10, 30]

export function SystemMonitorPanel({
  api, sessions, activeSessionId, visible, suspended, theme, slot,
  inventoryRequesting, inventoryRequestError, onRetryInventory,
}: SystemMonitorPanelProps) {
  const { t } = useTranslation()
  const connectedSessions = sessions.filter((session) => session.kind === 'ssh' && session.status === 'connected' &&
    supportsSessionTool(session.ssh_runtime, 'monitor'))
  return (
    <>
      {connectedSessions.map((session) => {
        const show = visible && session.id === activeSessionId
        return (
          <SessionMonitor
            key={observationSessionKey(session)}
            api={api}
            suspended={suspended}
            session={session}
            slot={show ? slot : null}
            theme={theme}
            inventoryRequesting={show && inventoryRequesting}
            inventoryRequestError={show ? inventoryRequestError : ''}
            onRetryInventory={show ? onRetryInventory : undefined}
          />
        )
      })}
      {visible && slot && !connectedSessions.some((session) => session.id === activeSessionId) ? createPortal(
        <WorkspaceEmptyState
          icon={<Activity size={20} aria-hidden="true" />}
          title={t('workbench.systemMonitor.emptyTitle')}
          description={t('workbench.systemMonitor.emptyHint')}
        />, slot,
      ) : null}
    </>
  )
}

interface SessionMonitorProps {
  suspended?: boolean
  api: ObservabilityReader
  session: ObservabilitySessionContext
  slot: HTMLDivElement | null
  theme: ThemeMode
  inventoryRequesting: boolean
  inventoryRequestError: string
  onRetryInventory?: () => void
}

const SessionMonitor = memo(function SessionMonitor({
  api, session, slot, theme, suspended, inventoryRequesting, inventoryRequestError, onRetryInventory,
}: SessionMonitorProps) {
  const { t, i18n } = useTranslation()
  const [intervalSeconds, setIntervalSeconds] = useState(5)
  const [cpuView, setCPUView] = useState<CPUView>('overall')
  const [networkName, setNetworkName] = useState<string>()
  const [diskName, setDiskName] = useState<string>()
  const sharedControl = monitorCapabilities(session.ssh_runtime).shared_control === true
  const monitor = useSessionMonitor(api, session.id, intervalSeconds, sharedControl, suspended)
  const waitingForControl = sharedControl && (!monitor.control || monitor.connection !== 'open')
  const disks = monitor.sample?.disk_io.devices

  if (disks?.some((disk) => !disk.warming) && !disks.some((disk) => disk.name === diskName)) {
    // 首次按吞吐量选盘，后续保留当前设备，避免数值变化造成图表跳转。
    const busiest = disks.reduce((selected, candidate) => {
      if (candidate.warming) return selected
      if (selected.warming) return candidate
      const selectedRate = selected.read_bytes_per_sec + selected.write_bytes_per_sec
      const candidateRate = candidate.read_bytes_per_sec + candidate.write_bytes_per_sec
      return candidateRate > selectedRate ? candidate : selected
    })
    setDiskName(busiest.name)
  }

  // 会话关闭时释放采样资源，标签页可见性只决定是否创建图表。
  if (!slot) return null

  const latest = monitor.sample
  const capabilities = monitorCapabilities(session.ssh_runtime, latest?.platform)
  const unsupported = monitor.status === 'unsupported'
  const paused = monitor.control?.paused ?? (monitor.paused || monitor.status === 'paused')
  const retryable = monitor.connection === 'closed' && !unsupported
  const phase = unsupported || monitor.connection === 'open'
    ? (paused && !unsupported ? 'paused' : monitor.status)
    : monitor.connection
  const phaseLabel = t(`workbench.systemMonitor.status.${phase}`)
  const actionLabel = t(retryable
    ? 'workbench.systemMonitor.retry'
    : paused ? 'workbench.systemMonitor.resume' : 'workbench.systemMonitor.pause')
  const diagnostic = (phase === 'failed' || phase === 'closed' || unsupported)
    ? monitor.message
    : latest?.partial ? t('workbench.systemMonitor.partial') : ''
  const inventoryFailed = session.inventory_status === 'failed' || Boolean(inventoryRequestError)
  const time = latest ? formatTime(latest.collected_at, i18n.language) : ''
  const title = t('workbench.systemMonitor.title')

  return createPortal(
    <section className={styles.root} aria-label={title}>
      <header className={styles.toolbar}>
        <div className={styles['toolbar-title']}>
          <span className={styles['toolbar-icon']}><Activity size={16} aria-hidden="true" /></span>
          <h3>{title}</h3>
          {!unsupported ? (
            <Tooltip title={actionLabel}>
              <Button
                type="text"
                size="small"
                className={styles['sampling-action']}
                aria-label={actionLabel}
                disabled={!retryable && waitingForControl}
                icon={retryable ? <RotateCw size={15} /> : paused ? <Play size={15} /> : <Pause size={15} />}
                onClick={retryable ? monitor.retry : () => monitor.setSamplingPaused(!paused)}
              />
            </Tooltip>
          ) : null}
        </div>
        <div className={styles['toolbar-meta']}>
          <div className={styles['sample-meta']}>
            <span className={styles.status} data-phase={phase} role="status">{phaseLabel}</span>
            {latest ? (
              <time dateTime={latest.collected_at} title={t('workbench.systemMonitor.updatedAt', { time })}>{time}</time>
            ) : null}
          </div>
          {!unsupported ? (
            <SelectControl<number>
              {...monitorSelectProps}
              className={styles.interval}
              popupMatchSelectWidth={96}
              aria-label={t('workbench.systemMonitor.interval')}
              disabled={waitingForControl}
              value={monitor.control?.interval_seconds ?? (sharedControl ? undefined : intervalSeconds)}
              onChange={sharedControl ? monitor.setSamplingInterval : setIntervalSeconds}
              options={intervalOptions.filter((seconds) => seconds >= capabilities.minimum_interval_seconds).map((seconds) => ({
                value: seconds,
                label: t('workbench.systemMonitor.intervalSeconds', { seconds }),
              }))}
            />
          ) : null}
        </div>
      </header>

      <div className={styles.content}>
        {inventoryFailed && !unsupported ? (
          <div className={styles.notice}>
            <CircleAlert size={15} aria-hidden="true" />
            <div>
              <strong>{t('workbench.systemInfo.failedTitle')}</strong>
              <p>{inventoryRequestError || session.inventory_message || t('workbench.systemInfo.failedHint')}</p>
              <Button type="link" size="small" loading={inventoryRequesting} onClick={onRetryInventory}>
                {t('workbench.systemInfo.retry')}
              </Button>
            </div>
          </div>
        ) : null}
        {latest ? (
          <>
            {diagnostic ? <p className={styles.notice}>{diagnostic}</p> : null}
            <MonitorResources
              session={session} sample={latest} history={monitor.history} theme={theme}
              cpuView={cpuView} onCPUViewChange={setCPUView}
            />
            <div className={styles['throughput-grid']}>
              <MonitorNetwork
                networks={latest.networks} defaultRouteInterface={latest.default_route_interface}
                warming={latest.status === 'warming' || Boolean(latest.network_warming)} totals={monitor.networkTotals}
                history={monitor.history} theme={theme} preferredName={networkName} onSelect={setNetworkName}
              />
              {capabilities.disk_io && <MonitorDiskIO
                diskIO={latest.disk_io} history={monitor.history} theme={theme}
                preferredName={diskName} onSelect={setDiskName}
              />}
            </div>
            <MonitorFilesystems disks={latest.disks} />
          </>
        ) : (
          <WorkspaceEmptyState
            tone={phase === 'failed' || phase === 'closed' ? 'danger' : 'neutral'}
            icon={<Activity size={20} aria-hidden="true" />}
            title={unsupported ? t('workbench.systemMonitor.unsupportedTitle') : phaseLabel}
            description={diagnostic || t(unsupported
              ? 'workbench.systemMonitor.unsupportedHint'
              : `workbench.systemMonitor.hint.${phase}`)}
          />
        )}
      </div>
    </section>, slot,
  )
})
