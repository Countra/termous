import { App, Button, Input, Popconfirm, Segmented, Tag, Tooltip } from 'antd'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Gauge,
  Hash,
  ListFilter,
  PlugZap,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  XOctagon,
} from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { RemoteProcessDetail, RemoteProcessPort, RemoteProcessSort, RemoteProcessSummary } from '#entities/observability'
import { FilterPopover, uiStyles, WorkspaceEmptyState, termousNotificationClassName } from '#shared/ui'
import type { ObservabilityGateway, ObservabilitySessionContext } from '../model/contracts'
import { type ProcessAutoRefreshSeconds, type SessionProcessQueryState, useSessionProcesses } from '../model/useSessionProcesses'
import styles from './Observability.module.scss'

export interface ProcessPanelProps {
  api: ObservabilityGateway
  session: ObservabilitySessionContext | null
  enabled: boolean
}

const autoRefreshOptions: ProcessAutoRefreshSeconds[] = [0, 5, 10, 30]

export function ProcessPanel({ api, session, enabled }: ProcessPanelProps) {
  const { t } = useTranslation()
  const { notification } = App.useApp()
  const processes = useSessionProcesses({ api, session, enabled })
  const { capabilities } = processes
  const items = processes.list?.items ?? []
  const detail = processes.detail
  const selectedPid = processes.selectedPid
  const showingDetail = Boolean(selectedPid)
  const hasActiveFilters = Boolean(
      processes.query.pid ||
      processes.query.port ||
      processes.query.autoRefreshSeconds !== processes.defaultQuery.autoRefreshSeconds,
  )
  const canTerminate = Boolean(enabled && capabilities.terminate && detail && selectedPid === detail.summary.pid && processes.terminatingPid === null)
  const updatedText = processes.lastUpdatedAt
    ? t('workbench.processes.collectedAt', { time: formatTime(processes.lastUpdatedAt) })
    : t('workbench.processes.updatedNever')

  const listSummary = processes.list
    ? t('workbench.processes.filtered', { count: processes.list.filtered, total: processes.list.total })
    : t('workbench.processes.total', { count: 0 })

  const autoRefreshSelectOptions = useMemo(
    () =>
      autoRefreshOptions.map((value) => ({
        value,
        label: value === 0 ? t('workbench.processes.manualRefresh') : `${value}s`,
      })),
    [t],
  )

  const terminateProcess = async (signal: 'term' | 'kill') => {
    if (!detail || !canTerminate) {
      return
    }
    try {
      const result = await processes.terminateProcess(detail.summary.pid, signal)
      if (!result) return
      if (!result.attempted) throw new Error(result.message)
      notification.success({
        title: t('workbench.processes.terminateSuccess'),
        description: result.message,
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
    } catch (error) {
      notification.error({
        title: t('workbench.processes.terminateFailed'),
        description: error instanceof Error ? error.message : undefined,
        duration: 4,
        role: 'alert',
        className: termousNotificationClassName,
      })
    }
  }

  const changeSort = (sort: RemoteProcessSort) => {
    const query = { ...processes.query, sort }
    processes.updateQuery({ sort })
    void processes.refresh(query)
  }

  const resetFilters = () => {
    processes.resetQuery()
    void processes.refresh(processes.defaultQuery)
  }

  const refreshWithQuery = (patch: Partial<SessionProcessQueryState>) => {
    const query = { ...processes.query, ...patch }
    processes.updateQuery(patch)
    void processes.refresh(query)
  }

  if (!processes.supported) {
    const unavailableKey = !session || session.kind !== 'ssh' || session.status !== 'connected' ? 'empty' : 'unsupported'
    return (
      <WorkspaceEmptyState
        icon={<Activity size={20} />}
        title={t(unavailableKey === 'empty' ? 'workbench.processes.emptyTitle' : 'workbench.processes.unsupportedTitle')}
        description={t(unavailableKey === 'empty' ? 'workbench.processes.emptyHint' : 'workbench.processes.unsupportedHint')}
      />
    )
  }

  return (
    <section className={[styles['process-panel'], styles.root].join(' ')}>
      <div className={styles['process-toolbar']}>
        <div className={styles['process-toolbar-status']}>
          <span className={[
            styles['process-status-dot'],
            styles[processes.error !== null ? 'is-danger' : processes.loading ? 'is-loading' : 'is-ready'],
          ].join(' ')} />
          <div>
            <strong>{listSummary}</strong>
            <span>{updatedText}</span>
          </div>
        </div>
        <Tooltip title={t('workbench.processes.refresh')}>
          <Button
            type="text"
            className={styles['process-icon-button']}
            aria-label={t('workbench.processes.refresh')}
            loading={processes.loading}
            icon={<RotateCcw size={15} />}
            onClick={() => void processes.refresh()}
          />
        </Tooltip>
      </div>

      <div className={styles['process-filter-panel']}>
        <Input
          className={`host-search-input ${uiStyles['search-input']} termous-search-input ${styles['process-search-input']}`}
          value={processes.query.text}
          allowClear
          variant="borderless"
          prefix={<Search size={14} aria-hidden="true" />}
          placeholder={t('workbench.processes.searchPlaceholder')}
          onChange={(event) => processes.updateQuery({ text: event.target.value })}
          onPressEnter={(event) => refreshWithQuery({ text: event.currentTarget.value })}
        />
        <FilterPopover
          content={
            <div className={styles['process-filter-popover-content']}>
              <div className={styles['process-filter-popover-head']}>
                <strong>{t('workbench.processes.filters')}</strong>
                <Button type="text" size="small" onClick={resetFilters}>
                  {t('workbench.processes.resetFilters')}
                </Button>
              </div>
              <div className={styles['process-filter-grid']}>
                <Input
                  className={styles['process-compact-input']}
                  value={processes.query.pid}
                  allowClear
                  variant="borderless"
                  prefix={<Hash size={13} aria-hidden="true" />}
                  placeholder={t('workbench.processes.pidPlaceholder')}
                  onChange={(event) => processes.updateQuery({ pid: event.target.value.replace(/[^\d]/g, '') })}
                  onPressEnter={(event) => refreshWithQuery({ pid: event.currentTarget.value.replace(/[^\d]/g, '') })}
                />
                {capabilities.port_filter && <Input
                  className={styles['process-compact-input']}
                  value={processes.query.port}
                  allowClear
                  variant="borderless"
                  prefix={<PlugZap size={13} aria-hidden="true" />}
                  placeholder={t('workbench.processes.portPlaceholder')}
                  onChange={(event) => processes.updateQuery({ port: event.target.value.replace(/[^\d]/g, '') })}
                  onPressEnter={(event) => refreshWithQuery({ port: event.currentTarget.value.replace(/[^\d]/g, '') })}
                />}
              </div>
              <label className={styles['process-filter-field']}>
                <span>{t('workbench.processes.refreshEvery')}</span>
                <Segmented
                  className={styles['process-refresh-segment']}
                  size="small"
                  value={processes.query.autoRefreshSeconds}
                  options={autoRefreshSelectOptions}
                  onChange={(value) => processes.updateQuery({ autoRefreshSeconds: Number(value) as ProcessAutoRefreshSeconds })}
                />
              </label>
            </div>
          }
        >
          <Button
            type="text"
            className={[
              styles['process-filter-button'],
              hasActiveFilters ? styles['is-active'] : '',
            ].filter(Boolean).join(' ')}
            icon={<SlidersHorizontal size={15} />}
          >
            {t('workbench.processes.filters')}
          </Button>
        </FilterPopover>
        <div className={styles['process-sort-strip']} aria-label={t('workbench.processes.sort')}>
          <span className={styles['process-sort-label']}>{t('workbench.processes.sort')}</span>
          <div className={styles['process-sort-options']} role="radiogroup">
            {capabilities.sort_options.map((sort) => (
              <button
                key={sort}
                type="button"
                role="radio"
                aria-checked={processes.query.sort === sort}
                className={[
                  styles['process-sort-option'],
                  processes.query.sort === sort ? styles['is-active'] : '',
                ].filter(Boolean).join(' ')}
                onClick={() => changeSort(sort)}
              >
                {t(`workbench.processes.sortOptions.${sort}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {processes.error !== null ? (
        <WorkspaceEmptyState
          className={styles['process-error-state']}
          tone="danger"
          icon={<AlertTriangle size={20} />}
          title={t('workbench.processes.loadFailed')}
          description={processes.error || undefined}
        />
      ) : null}

      <div className={styles['process-content']}>
        {!enabled ? null : showingDetail ? (
          <ProcessDetailView
            key={`${session?.id}:${selectedPid}`}
            detail={detail}
            loading={processes.detailLoading}
            error={processes.detailError}
            selectedPid={selectedPid}
            terminatingPid={processes.terminatingPid}
            canTerminate={canTerminate}
            capabilities={capabilities}
            onBack={processes.clearSelection}
            onTerminate={() => void terminateProcess('term')}
            onForceTerminate={() => void terminateProcess('kill')}
          />
        ) : (
          <div className={styles['process-list']} aria-label={t('workbench.processes.processList')}>
            {items.length === 0 && !processes.loading && processes.error === null ? (
              <WorkspaceEmptyState
                className={styles['process-empty-list']}
                icon={<ListFilter size={20} />}
                title={t(processes.list ? 'workbench.processes.noResults' : 'workbench.processes.loading')}
                description={processes.list ? undefined : t('workbench.processes.emptyListHint')}
              />
            ) : null}
            {items.map((item) => (
              <ProcessRow key={item.pid} item={item} showUsagePercent={capabilities.usage_percent} selected={selectedPid === item.pid} onSelect={() => void processes.selectProcess(item.pid)} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

interface ProcessRowProps {
  item: RemoteProcessSummary
  showUsagePercent: boolean
  selected: boolean
  onSelect: () => void
}

function ProcessRow({ item, showUsagePercent, selected, onSelect }: ProcessRowProps) {
  const { t } = useTranslation()
  const ports = item.listening_ports ?? []
  const visiblePorts = ports.slice(0, 2)
  const hiddenPortCount = ports.length - visiblePorts.length
  const portSummary = ports.map((port) => `:${port}`).join('  ')
  const compactPortSummary = visiblePorts.map((port) => port).join(' / ')
  const command = item.command_line || item.name
  return (
    <button
      type="button"
      className={[
        styles['process-row'],
        selected ? styles['is-selected'] : '',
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
            <span>{compactPortSummary}</span>
            {hiddenPortCount > 0 ? <em>{`+${hiddenPortCount}`}</em> : null}
          </span>
        </Tooltip>
      ) : null}
      <div className={styles['process-row-statline']}>
        <span>{`PID ${item.pid}`}</span>
        {showUsagePercent && <span>{`${t('workbench.processes.cpu')} ${formatPercent(item.cpu_percent)}`}</span>}
        <span>{`${t('workbench.processes.memory')} ${showUsagePercent ? formatPercent(item.memory_percent) : formatBytes(item.rss_bytes)}`}</span>
      </div>
    </button>
  )
}

interface ProcessDetailViewProps {
  detail: RemoteProcessDetail | null
  loading: boolean
  error: string | null
  selectedPid: number | null
  terminatingPid: number | null
  canTerminate: boolean
  capabilities: ReturnType<typeof useSessionProcesses>['capabilities']
  onBack: () => void
  onTerminate: () => void
  onForceTerminate: () => void
}

function ProcessDetailView({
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
  if (!detail && !loading && error === null) {
    return (
      <WorkspaceEmptyState
        className={styles['process-detail-empty']}
        icon={<Gauge size={20} />}
        title={t('workbench.processes.noSelection')}
      />
    )
  }
  if (loading) {
    return (
      <div className={[styles['process-detail-card'], styles['is-loading']].join(' ')}>
        <Button type="text" className={styles['process-detail-back']} icon={<ArrowLeft size={14} />} onClick={onBack}>
          {t('workbench.processes.backToList')}
        </Button>
        <span className={styles['process-detail-spinner']} />
        <strong>{t('workbench.processes.detailLoading')}</strong>
        {selectedPid ? <small>{`PID ${selectedPid}`}</small> : null}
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
  const warnings = [...(summary.warnings ?? []), ...(detail.warnings ?? [])]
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
        {capabilities.usage_percent && <ProcessKpi label={t('workbench.processes.cpu')} value={formatPercent(summary.cpu_percent)} />}
        <ProcessKpi label={t('workbench.processes.memory')} value={capabilities.usage_percent ? formatPercent(summary.memory_percent) : formatBytes(summary.rss_bytes)} />
        <ProcessKpi label={t('workbench.processes.runtime')} value={summary.runtime_unavailable ? t('fields.none') : formatDuration(summary.runtime_seconds)} />
      </div>
      <dl className={styles['process-detail-list']}>
        <ProcessDetailItem label={t('workbench.processes.parentPid')} value={String(summary.ppid || '-')} />
        {capabilities.context_details && <>
          <ProcessDetailItem label={t('workbench.processes.memory')} value={formatBytes(summary.rss_bytes)} />
          <ProcessDetailItem label={t('workbench.processes.workingDirectory')} value={detail.cwd || t('fields.none')} />
        </>}
        <ProcessDetailItem label={t('workbench.processes.executable')} value={detail.executable || t('fields.none')} />
        <ProcessDetailItem label={t('workbench.processes.commandLine')} value={detail.full_command_line || summary.command_line || t('fields.none')} />
      </dl>
      {capabilities.port_filter && <ProcessPorts ports={detail.ports ?? []} />}
      {warnings.length > 0 ? (
        <div className={styles['process-warning-strip']}>
          <AlertTriangle size={14} />
          <span>{warnings.join(' · ')}</span>
        </div>
      ) : null}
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
          {`${port.protocol.toUpperCase()} ${port.local_address}:${port.local_port}`}
        </span>
      ))}
    </div>
  )
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) {
    return '0%'
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)}%`
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return '0 B'
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = value
  let unitIndex = 0
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex += 1
  }
  return `${size.toFixed(size >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '-'
  }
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

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
