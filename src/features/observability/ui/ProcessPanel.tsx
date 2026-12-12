import { App, Button, Input, Segmented, Tooltip } from 'antd'
import {
  Activity,
  AlertTriangle,
  Hash,
  PlugZap,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteProcessSort } from '#entities/observability'
import { FilterPopover, uiStyles, WorkspaceEmptyState, termousNotificationClassName } from '#shared/ui'
import type { ObservabilityGateway, ObservabilitySessionContext } from '../model/contracts'
import { type ProcessAutoRefreshSeconds, type SessionProcessQueryState, useSessionProcesses } from '../model/useSessionProcesses'
import { ProcessDetailView, ProcessList } from './ProcessResults'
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
  const detail = processes.detail
  const selectedPid = processes.selectedPid
  const showingDetail = selectedPid !== null
  const hasActiveFilters = Boolean(
    processes.query.pid ||
    (capabilities.port_filter && processes.query.port) ||
    processes.query.autoRefreshSeconds !== processes.defaultQuery.autoRefreshSeconds,
  )
  const loading = showingDetail ? processes.detailLoading : processes.loading
  const error = showingDetail ? processes.detailError : processes.error
  const canTerminate = Boolean(enabled && capabilities.terminate && detail && !loading && selectedPid === detail.summary.pid && processes.terminatingPid === null)
  const updatedAt = showingDetail ? detail?.collected_at : processes.lastUpdatedAt
  const updatedText = updatedAt
    ? t('workbench.processes.collectedAt', { time: formatTime(updatedAt) })
    : t(loading && !showingDetail ? 'workbench.processes.loading' : 'workbench.processes.updatedNever')

  const listSummary = processes.list
    ? t('workbench.processes.filtered', { count: processes.list.filtered, total: processes.list.total })
    : t('workbench.processes.processList')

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
    <section className={styles['process-panel']}>
      <div className={styles['process-toolbar']}>
        <div className={styles['process-toolbar-status']}>
          <span className={[
            styles['process-status-dot'],
            styles[error !== null ? 'is-danger' : loading ? 'is-loading' : 'is-ready'],
          ].join(' ')} />
          <div>
            <strong>{showingDetail ? t('workbench.processes.details') : listSummary}</strong>
            <span>{updatedText}</span>
          </div>
        </div>
        <Tooltip title={t('workbench.processes.refresh')}>
          <Button
            type="text"
            className={styles['process-icon-button']}
            aria-label={t('workbench.processes.refresh')}
            loading={loading}
            disabled={processes.terminatingPid !== null}
            icon={<RotateCcw size={15} />}
            onClick={() => void processes.refresh()}
          />
        </Tooltip>
      </div>

      {!showingDetail && <div className={styles['process-filter-panel']}>
        <Input
          className={`host-search-input ${uiStyles['search-input']} termous-search-input ${styles['process-search-input']}`}
          value={processes.query.text}
          allowClear
          variant="borderless"
          prefix={<Search size={14} aria-hidden="true" />}
          placeholder={t(capabilities.context_details ? 'workbench.processes.searchPlaceholder' : 'workbench.processes.searchNameOrPID')}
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
      </div>}

      <div className={styles['process-content']} aria-busy={loading}>
        {!enabled ? null : selectedPid !== null ? (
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
        ) : processes.error !== null ? (
          <WorkspaceEmptyState
            className={styles['process-error-state']}
            tone="danger"
            icon={<AlertTriangle size={20} />}
            title={t('workbench.processes.loadFailed')}
            description={processes.error || undefined}
          />
        ) : processes.list ? (
          <ProcessList
            list={processes.list}
            appliedPort={processes.appliedPort}
            showUsagePercent={capabilities.usage_percent}
            onSelect={processes.selectProcess}
          />
        ) : null}
      </div>
    </section>
  )
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
