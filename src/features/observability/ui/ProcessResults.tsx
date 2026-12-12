import { Button, Popconfirm, Tag, Tooltip } from 'antd'
import { Activity, AlertTriangle, ArrowLeft, ListFilter, PlugZap, Square, XOctagon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { RemoteProcessDetail, RemoteProcessListResult, RemoteProcessPort, RemoteProcessSummary } from '#entities/observability'
import type { processCapabilities } from '#entities/session'
import { formatBytes } from '#shared/format'
import { uiStyles, WorkspaceEmptyState } from '#shared/ui'
import styles from './Observability.module.scss'

interface ProcessListProps {
  list: RemoteProcessListResult
  appliedPort?: number
  showUsagePercent: boolean
  onSelect: (pid: number) => void
}

export function ProcessList({ list, appliedPort, showUsagePercent, onSelect }: ProcessListProps) {
  const { t } = useTranslation()
  const showEmpty = !list.items.length && !(appliedPort && portsIncomplete(list))
  return (
    <div className={styles['process-list']} aria-label={t('workbench.processes.processList')}>
      <ProcessWarnings result={list} />
      {showEmpty && (
        <WorkspaceEmptyState
          className={styles['process-empty-list']}
          icon={<ListFilter size={20} />}
          title={t('workbench.processes.noResults')}
        />
      )}
      {list.items.map((item) => (
        <ProcessRow key={item.pid} item={item} appliedPort={appliedPort} showUsagePercent={showUsagePercent} onSelect={() => onSelect(item.pid)} />
      ))}
    </div>
  )
}

interface ProcessRowProps {
  item: RemoteProcessSummary
  appliedPort?: number
  showUsagePercent: boolean
  onSelect: () => void
}

function ProcessRow({ item, appliedPort, showUsagePercent, onSelect }: ProcessRowProps) {
  const { t } = useTranslation()
  const ports = item.listening_ports ?? []
  const visiblePorts = appliedPort && ports.includes(appliedPort) ? [appliedPort] : ports.slice(0, 2)
  const hiddenPortCount = ports.length - visiblePorts.length
  const portSummary = ports.map((port) => `:${port}`).join('  ')
  const command = item.command_line || `PID ${item.pid}`
  const memory = showUsagePercent
    ? [formatPercent(item.memory_percent, item.memory_unavailable), processMemorySize(item)].filter(Boolean).join(' · ')
    : processMemorySize(item) ?? '—'
  return (
    <button
      type="button"
      className={[
        styles['process-row'],
        ports.length > 0 ? styles['has-ports'] : '',
      ].filter(Boolean).join(' ')}
      onClick={onSelect}
    >
      <div className={styles['process-row-main']}>
        <span className={styles['process-row-icon']}>
          <Activity size={15} />
        </span>
        <div>
          <strong>{item.name || `PID ${item.pid}`}</strong>
          <Tooltip title={command}>
            <small>{command}</small>
          </Tooltip>
        </div>
      </div>
      {ports.length > 0 ? (
        <Tooltip title={portSummary} classNames={{ root: `${uiStyles.tooltip} termous-tooltip` }}>
          <span className={styles['process-row-port-summary']} aria-label={t('workbench.processes.portsShort', { count: ports.length })}>
            <PlugZap size={12} />
            <span>{visiblePorts.join(' / ')}</span>
            {hiddenPortCount > 0 ? <em>{`+${hiddenPortCount}`}</em> : null}
          </span>
        </Tooltip>
      ) : null}
      <div className={styles['process-row-statline']}>
        {item.command_line && <span>{`PID ${item.pid}`}</span>}
        {showUsagePercent && <span>{`${t('workbench.processes.cpu')} ${formatPercent(item.cpu_percent, item.cpu_unavailable)}`}</span>}
        <span>{t('workbench.processes.memory')} {memory}</span>
      </div>
    </button>
  )
}

interface ProcessDetailViewProps {
  detail: RemoteProcessDetail | null
  loading: boolean
  error: string | null
  selectedPid: number
  terminatingPid: number | null
  canTerminate: boolean
  capabilities: ReturnType<typeof processCapabilities>
  onBack: () => void
  onTerminate: () => void
  onForceTerminate: () => void
}

export function ProcessDetailView({
  detail,
  loading,
  error,
  selectedPid,
  terminatingPid,
  canTerminate,
  capabilities,
  onBack,
  onTerminate,
  onForceTerminate,
}: ProcessDetailViewProps) {
  const { t } = useTranslation()
  if (loading && !detail) {
    return (
      <div className={[styles['process-detail-card'], styles['is-loading']].join(' ')}>
        <Button type="text" className={styles['process-detail-back']} icon={<ArrowLeft size={14} />} onClick={onBack}>
          {t('workbench.processes.backToList')}
        </Button>
        <span className={styles['process-detail-spinner']} />
        <strong>{t('workbench.processes.detailLoading')}</strong>
        <small>{`PID ${selectedPid}`}</small>
      </div>
    )
  }
  if (error !== null) {
    return (
      <div className={styles['process-detail-card']}>
        <Button type="text" className={styles['process-detail-back']} icon={<ArrowLeft size={14} />} onClick={onBack}>
          {t('workbench.processes.backToList')}
        </Button>
        <WorkspaceEmptyState
          className={styles['process-detail-empty']}
          tone="danger"
          icon={<AlertTriangle size={20} />}
          title={t('workbench.processes.loadFailed')}
          description={error || undefined}
        />
      </div>
    )
  }
  if (!detail) {
    return null
  }
  const summary = detail.summary
  const stateText = summary.state || t('fields.none')
  const stateTooltip = summary.state ? getProcessStateTooltip(summary.state, t) : t('workbench.processes.stateEmptyHint')
  return (
    <article className={styles['process-detail-card']}>
      <Button type="text" className={styles['process-detail-back']} icon={<ArrowLeft size={14} />} onClick={onBack}>
        {t('workbench.processes.backToList')}
      </Button>
      <div className={styles['process-detail-head']}>
        <div>
          <strong>{summary.name || `PID ${summary.pid}`}</strong>
          <small>{capabilities.context_details ? `PID ${summary.pid} · ${summary.user || t('fields.none')}` : `PID ${summary.pid}`}</small>
        </div>
        {capabilities.context_details && <Tooltip
          title={stateTooltip}
          placement="left"
          classNames={{ root: `${uiStyles.tooltip} termous-tooltip ${styles['process-state-tooltip-root']}` }}
        >
          <Tag className={styles['process-state-tag']}>{stateText}</Tag>
        </Tooltip>}
      </div>
      <div className={styles['process-detail-kpis']}>
        {capabilities.usage_percent && <ProcessKpi label={t('workbench.processes.cpu')} value={formatPercent(summary.cpu_percent, summary.cpu_unavailable)} />}
        <ProcessKpi label={t('workbench.processes.memory')} value={capabilities.usage_percent ? formatPercent(summary.memory_percent, summary.memory_unavailable) : processMemorySize(summary) ?? '—'} />
        <ProcessKpi label={t('workbench.processes.runtime')} value={summary.runtime_unavailable ? t('fields.none') : formatDuration(summary.runtime_seconds)} />
      </div>
      <dl className={styles['process-detail-list']}>
        <ProcessDetailItem label={t('workbench.processes.parentPid')} value={String(summary.ppid || '-')} />
        {capabilities.usage_percent && <ProcessDetailItem
          label={t(capabilities.context_details ? 'workbench.processes.memory' : 'workbench.processes.workingSet')}
          value={processMemorySize(summary) ?? '—'}
        />}
        {capabilities.context_details && <ProcessDetailItem label={t('workbench.processes.workingDirectory')} value={detail.cwd || t('fields.none')} />}
        <ProcessDetailItem label={t('workbench.processes.executable')} value={detail.executable || t('fields.none')} />
        <ProcessDetailItem label={t('workbench.processes.commandLine')} value={detail.full_command_line || summary.command_line || t('fields.none')} />
      </dl>
      {capabilities.port_filter && (detail.ports?.length || !portsIncomplete(detail)) ? <ProcessPorts ports={detail.ports ?? []} /> : null}
      <ProcessWarnings result={detail} />
      {capabilities.terminate && <div className={styles['process-detail-actions']}>
        <Popconfirm
          title={t('workbench.processes.terminateTitle', { pid: summary.pid })}
          description={t('workbench.processes.terminateContent', { pid: summary.pid })}
          okText={t('workbench.processes.terminate')}
          cancelText={t('app.cancel')}
          onConfirm={onTerminate}
        >
          <Button
            className={`${uiStyles['secondary-button']} secondary-button ${styles['process-terminate-button']}`}
            disabled={!canTerminate}
            loading={terminatingPid === summary.pid}
            icon={<Square size={13} />}
          >
            {t('workbench.processes.terminate')}
          </Button>
        </Popconfirm>
        <Popconfirm
          title={t('workbench.processes.forceTerminateTitle', { pid: summary.pid })}
          description={t('workbench.processes.forceTerminateContent', { pid: summary.pid })}
          okText={t('workbench.processes.forceTerminate')}
          cancelText={t('app.cancel')}
          okButtonProps={{ danger: true }}
          onConfirm={onForceTerminate}
        >
          <Button
            danger
            className={`${uiStyles['danger-button']} danger-button ${styles['process-terminate-button']}`}
            disabled={!canTerminate}
            loading={terminatingPid === summary.pid}
            icon={<XOctagon size={14} />}
          >
            {t('workbench.processes.forceTerminate')}
          </Button>
        </Popconfirm>
      </div>}
    </article>
  )
}

const processStateCodeKeys: Record<string, string> = {
  R: 'running',
  S: 'sleeping',
  D: 'uninterruptibleSleep',
  I: 'idleKernelThread',
  T: 'stopped',
  t: 'tracingStopped',
  Z: 'zombie',
  X: 'dead',
  x: 'dead',
  K: 'wakeKill',
  W: 'paging',
  P: 'parked',
  '<': 'highPriority',
  N: 'lowPriority',
  L: 'lockedMemory',
  s: 'sessionLeader',
  l: 'multiThreaded',
  '+': 'foregroundGroup',
}

function getProcessStateTooltip(state: string, t: TFunction) {
  const explanations = Array.from(state).map((code) => {
    const key = processStateCodeKeys[code] ?? 'unknown'
    return t(`workbench.processes.stateCodes.${key}`, { code })
  })
  return (
    <div className={styles['process-state-tooltip']}>
      <strong>{t('workbench.processes.stateTooltipTitle', { state })}</strong>
      <span>{t('workbench.processes.stateTooltipHint')}</span>
      <ul>
        {explanations.map((text, index) => (
          <li key={`${state}-${index}`}>{text}</li>
        ))}
      </ul>
    </div>
  )
}

function ProcessKpi({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles['process-kpi']}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function ProcessDetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <Tooltip title={value}>
        <dd>{value}</dd>
      </Tooltip>
    </div>
  )
}

type ProcessNotice = Pick<RemoteProcessDetail, 'ports_status' | 'warnings'> & { summary?: RemoteProcessSummary }

function portsIncomplete(result: ProcessNotice | null) {
  return result?.ports_status === 'partial' || result?.ports_status === 'unavailable'
}

function ProcessWarnings({ result }: { result: ProcessNotice }) {
  const { t } = useTranslation()
  const warnings = [...(result.summary?.warnings ?? []), ...(result.warnings ?? [])]
  const message = portsIncomplete(result)
    ? t(result.ports_status === 'partial' ? 'workbench.processes.portsPartial' : 'workbench.processes.portsUnavailable')
    : warnings.join(' · ')
  if (!message) return null
  return (
    <div className={styles['process-warning-strip']} role="status" title={warnings.join(' · ') || message}>
      <AlertTriangle size={14} />
      <span>{message}</span>
    </div>
  )
}

function ProcessPorts({ ports }: { ports: RemoteProcessPort[] }) {
  const { t } = useTranslation()
  if (ports.length === 0) {
    return <div className={styles['process-port-empty']}>{t('workbench.processes.noPorts')}</div>
  }
  return (
    <div className={styles['process-port-list']}>
      {ports.map((port, index) => (
        <span key={`${port.protocol}-${port.local_address}-${port.local_port}-${index}`}>
          <PlugZap size={12} />
          {`${port.protocol.toUpperCase()} ${formatEndpoint(port)}`}
        </span>
      ))}
    </div>
  )
}

function formatEndpoint({ local_address: address, local_port: port }: RemoteProcessPort) {
  return address.includes(':') && !address.startsWith('[') ? `[${address}]:${port}` : `${address}:${port}`
}

function formatPercent(value: number, unavailable = false): string {
  if (unavailable || !Number.isFinite(value)) return '—'
  return `${Number(value.toFixed(1))}%`
}

function processMemorySize(item: RemoteProcessSummary) {
  return item.memory_unavailable && !item.rss_bytes ? null : formatBytes(item.rss_bytes)
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  if (seconds < 60) return `${Math.floor(seconds)}s`
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) {
    return `${days}d ${hours}h`
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`
  }
  return `${minutes}m`
}
