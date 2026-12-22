import { Button, Input, Segmented, Skeleton, Tooltip, type GetRef } from 'antd'
import { Plus, RefreshCw, Search } from 'lucide-react'
import { PanelToggleButton } from '#shared/ui'
import { useId, useLayoutEffect, useRef, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { Run, Script } from '#entities/desktop-workflow'
import { isRunActive } from '../../model/messages'
import type { RunPagination } from '../../model/useRemoteWorkflowData'
import { WorkflowRunList } from './WorkflowRunList'
import { WorkflowScriptList } from './WorkflowScriptList'
import styles from './WorkflowCatalog.module.scss'

interface Props {
  id?: string
  scripts: Script[]
  runs: Run[]
  pagination?: RunPagination
  view: 'scripts' | 'runs'
  selectedScript?: string
  loadingScriptID?: string
  selectedRun?: string
  active?: boolean
  busy: boolean
  loading: boolean
  failed?: boolean
  onCreate?: () => void
  onSelectScript: (id: string) => void
  onSelectRun: (id: string) => void
  onRefresh: () => void
  collapsed: boolean
  overlay?: boolean
  onToggle: () => void
  queries: { scripts: string; runs: string }
  runFilter: 'all' | 'active'
  onQueriesChange: (queries: { scripts: string; runs: string }) => void
  onRunFilterChange: (filter: 'all' | 'active') => void
}

export function WorkflowCatalog(props: Props) {
  const { t } = useTranslation()
  const { queries, runFilter } = props
  const search = queries[props.view]
  const query = search.trim().toLocaleLowerCase()
  const scripts = props.scripts.filter((item) => `${item.name} ${item.description} ${(item.tags ?? []).join(' ')}`.toLocaleLowerCase().includes(query))
  const runs = props.runs.filter((run) => `${run.name} ${run.target_name ?? ''}`.toLocaleLowerCase().includes(query) && (runFilter === 'all' || isRunActive(run.state)))
  const activeCount = props.runs.filter((run) => isRunActive(run.state)).length
  const history = props.view === 'runs'
  const awaitingCatalog = props.loading && (history ? props.runs : props.scripts).length === 0
  const scriptsBusy = props.busy && props.loadingScriptID === undefined
  const count = history ? runs.length : scripts.length
  const emptyLabel = history ? 'desktopWorkflow.noRuns' : props.onCreate ? 'desktopWorkflow.noWorkflows' : 'desktopWorkflow.remote.noRunnable'
  const heading = t(history ? 'desktopWorkflow.runs' : 'desktopWorkflow.library')
  const createLabel = t('desktopWorkflow.createWorkflow')
  const contentId = useId()
  const scroll = useRef<HTMLDivElement>(null)
  const expand = useRef<GetRef<typeof Button>>(null)
  const collapse = useRef<GetRef<typeof Button>>(null)
  const restoreToggleFocus = useRef(false)

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [props.view, query, runFilter])

  useLayoutEffect(() => {
    if (!restoreToggleFocus.current) return
    restoreToggleFocus.current = false
    const toggle = props.collapsed ? expand.current : collapse.current
    toggle?.focus({ preventScroll: true })
  }, [props.collapsed])

  const toggleLibrary = (event: MouseEvent<HTMLButtonElement>) => {
    restoreToggleFocus.current = event.currentTarget === document.activeElement
    props.onToggle()
  }

  return <aside id={props.id} className={styles.catalog} data-tour="automation-library" data-collapsed={props.collapsed || undefined} aria-label={heading}
    onKeyDown={event => {
      if (!props.overlay || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
        !event.currentTarget.contains(event.target as Node)) return
      event.preventDefault()
      event.stopPropagation()
      restoreToggleFocus.current = true
      props.onToggle()
    }}>
    <div className={styles.rail} hidden={!props.collapsed}>
      <Tooltip title={t('desktopWorkflow.expandLibrary')} placement="right">
        <PanelToggleButton ref={expand} side="left" expanded={false} aria-controls={contentId}
          aria-label={t('desktopWorkflow.expandLibrary')} onClick={toggleLibrary} />
      </Tooltip>
      <span className={styles['rail-divider']} />
      {props.onCreate && <Tooltip title={createLabel} placement="right"><Button type="text" aria-label={createLabel} disabled={props.busy} icon={<Plus size={18} />} onClick={props.onCreate} /></Tooltip>}
    </div>
    <div id={contentId} className={styles.expanded} hidden={props.collapsed}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <Tooltip title={t('desktopWorkflow.collapseLibrary')}>
            <PanelToggleButton ref={collapse} side="left" expanded iconSize={16} size="small" className={styles.toggle}
              aria-controls={contentId} aria-label={t('desktopWorkflow.collapseLibrary')} onClick={toggleLibrary} />
          </Tooltip>
          <h2 className={styles.title}>{heading}</h2>
        </div>
        {!history && props.onCreate && <Button type="primary" size="small" icon={<Plus size={15} />} className={styles.create}
          aria-label={createLabel} disabled={props.busy} onClick={props.onCreate}>{t('desktopWorkflow.create')}</Button>}
      </header>
      <div className={styles.tools}>
        <Input size="small" className={styles.search} aria-label={t('desktopWorkflow.search')} prefix={<Search size={14} aria-hidden />}
          placeholder={t('desktopWorkflow.search')} value={search} allowClear
          onChange={event => props.onQueriesChange({ ...queries, [props.view]: event.target.value })}
          onKeyDown={event => {
            if (history || event.key !== 'ArrowDown' || event.nativeEvent.isComposing ||
                event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            const entry = scroll.current?.querySelector<HTMLButtonElement>('button[data-workflow-entry][tabindex="0"]:enabled')
            if (entry) { event.preventDefault(); entry.focus() }
          }} />
        {history && <Segmented block size="small" value={runFilter} options={[{ value: 'all', label: t('desktopWorkflow.allRuns') }, { value: 'active', label: t('desktopWorkflow.activeRuns', { count: activeCount }) }]} onChange={props.onRunFilterChange} />}
      </div>
      <div className={styles.body}>
        <div className={styles['list-header']}>
          <span>{awaitingCatalog ? t('desktopWorkflow.loading') : props.failed ? '—' : t('desktopWorkflow.libraryCount', { count })}</span>
          <Tooltip title={t('desktopWorkflow.refresh')}>
            <Button type="text" size="small" className={styles.refresh} aria-label={t('desktopWorkflow.refresh')}
              loading={props.loading} icon={<RefreshCw size={14} />} onClick={props.onRefresh} />
          </Tooltip>
        </div>
        <div ref={scroll} className={styles.scroll} aria-busy={props.loading}>
          {history ? <WorkflowRunList runs={runs} selected={props.selectedRun} onSelect={props.onSelectRun} />
            : scripts.length > 0 && <WorkflowScriptList scripts={scripts} selected={props.selectedScript} pendingID={props.loadingScriptID} busy={scriptsBusy} filter={query}
              previewEnabled={props.active !== false && !props.collapsed && !scriptsBusy} onSelect={props.onSelectScript} />}
          {awaitingCatalog && <div className={styles.skeleton} aria-hidden>
            <Skeleton title={false} paragraph={{ rows: 3, width: ['88%', '82%', '92%'] }} />
          </div>}
          {!awaitingCatalog && count === 0 && <div className={styles.empty} role="status">{query && !props.failed && <Search size={20} aria-hidden />}
            <span>{props.failed ? t(history ? 'desktopWorkflow.remote.runsFailed' : 'desktopWorkflow.remote.scriptsFailed')
              : t(query ? 'desktopWorkflow.noResults' : emptyLabel)}</span>
          </div>}
          {history && props.pagination && <Button type="text" block loading={props.pagination.loading}
            onClick={props.pagination.load}>{t(props.pagination.failed ? 'desktopWorkflow.remote.retryEarlier' : 'desktopWorkflow.remote.earlier')}</Button>}
        </div>
      </div>
    </div>
  </aside>
}
