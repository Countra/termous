import { Select, Spin, type RefSelectProps } from 'antd'
import { AppWindow, CircleAlert, Monitor, MonitorPlay, Search } from 'lucide-react'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { sourceValue, workflowSources, type SourceKind, type SourceOption } from '../../model/workflowSources'
import type { WorkflowTarget } from '../../model/target'
import type { WorkflowEnvironment } from '../../model/workspace/types'
import styles from './WorkflowSourceSelect.module.scss'

const kinds: SourceKind[] = ['screen', 'session', 'window']
const icons = { screen: Monitor, session: MonitorPlay, window: AppWindow }

interface Props extends Pick<WorkflowEnvironment, 'hostSources' | 'hostSourceStatus' | 'sessionStatus'> {
  sessions?: WorkflowEnvironment['sessions']
  target: WorkflowTarget
  onSelect: (target: WorkflowTarget) => void
  className?: string
  disabled?: boolean
  allowClear?: boolean
  showSessionHost?: boolean
  label?: string
}

export function WorkflowSourceSelect({ hostSources, hostSourceStatus, sessions, sessionStatus, target, onSelect,
  className, disabled, allowClear, showSessionHost, label }: Props) {
  const { t } = useTranslation()
  const trigger = useRef<RefSelectProps>(null)
  const [open, setOpen] = useState(false)
  const [popup, setPopup] = useState({ width: 392, height: 288 })
  const [filter, setFilter] = useState<SourceKind | 'all'>('all')
  const [search, setSearch] = useState('')
  const groups = useMemo(() => workflowSources(hostSources ?? [], sessions ?? [], t('desktopWorkflow.elements.untitledWindow')),
    [hostSources, sessions, t])
  const available = kinds.filter(kind => groups[kind].length || filter === kind)
  const filters = ['all', ...available] as const
  const all = useMemo(() => kinds.flatMap(kind => groups[kind]), [groups])
  const value = sourceValue(target)
  const selected = all.find(option => option.value === value)
  const targetLoading = (target.mode === 'host' ? hostSourceStatus : sessionStatus) === 'loading'
  const selectedLabel = showSessionHost && selected?.session
    ? [selected.session.host_name, selected.session.profile_name].filter(Boolean).join(' · ') || selected.session.id
    : selected?.label ?? t(targetLoading ? 'desktopWorkflow.sources.loading' : 'desktopWorkflow.sources.unavailable')
  const hostStatus = filter === 'session' ? undefined : hostSourceStatus
  const sessionsStatus = filter === 'all' || filter === 'session' ? sessionStatus : undefined
  const loading = hostStatus === 'loading' || sessionsStatus === 'loading'
  const failed = hostStatus === 'failed' || sessionsStatus === 'failed'
  const field = label ?? t('desktopWorkflow.selectSession')
  const names = { all: t('desktopWorkflow.sources.all'), screen: t('desktopWorkflow.sources.screen'),
    session: t('desktopWorkflow.sources.session'), window: t('desktopWorkflow.sources.window') }
  // 刷新中即便某一类暂时消失也不跳到其他类别，避免误选。
  const items = filter === 'all' ? all : groups[filter]
  const query = search.trim().toLocaleLowerCase()
  const options = !query ? items : items.filter(item =>
    [item.label, item.session?.host_name, item.target.host?.host.title, names[item.kind]]
      .some(value => value?.toLocaleLowerCase().includes(query)))
  useLayoutEffect(() => {
    const element = trigger.current?.nativeElement
    if (!open || !element) return
    const measure = () => {
      const { top, bottom, width } = element.getBoundingClientRect()
      // 给分类栏和弹层边距留出高度，避免小窗口中弹层反向覆盖搜索框。
      const space = Math.max(top, window.innerHeight - bottom) - (failed ? 106 : 66)
      setPopup({ width: Math.max(392, width), height: Math.min(288, Math.max(72, Math.floor(space / 36) * 36)) })
    }
    measure()
    // 分栏和弹层也会跟随窗口缩放，等它们完成重排再更新虚拟列表的高度。
    let timer: number | undefined
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(measure, 80)
    }
    window.addEventListener('resize', schedule)
    return () => { window.clearTimeout(timer); window.removeEventListener('resize', schedule) }
  }, [open, failed])
  const progress = <span role="status" className={styles.status}><Spin size="small" />{t('desktopWorkflow.sources.loading')}</span>
  const failure = <span role="status" className={styles.status}><CircleAlert size={14} aria-hidden />
    {t(!all.length ? 'desktopWorkflow.sources.failed' : hostStatus === 'failed'
      ? 'desktopWorkflow.sources.hostFailed' : 'desktopWorkflow.sources.sessionFailed')}</span>
  const empty = loading ? progress : failed && !items.length ? failure : <span className={styles.status} role="status">
    <Search size={15} aria-hidden />{t(query ? 'desktopWorkflow.sources.noMatch' : 'desktopWorkflow.sources.empty')}</span>
  return <Select<string, SourceOption> ref={trigger} className={className} aria-label={field} aria-busy={loading}
    classNames={{ popup: { root: styles.popup } }} styles={{ popup: { root: { minWidth: 0 } } }}
    popupMatchSelectWidth={popup.width} listHeight={popup.height}
    loading={loading && !open} disabled={disabled} allowClear={allowClear && !!value && !search}
    placeholder={open ? t('desktopWorkflow.sources.search') : !all.length && loading ? t('desktopWorkflow.sources.loading') : field}
    value={value} labelRender={() => selectedLabel} options={options}
    showSearch={{ searchValue: search, onSearch: setSearch, filterOption: false }}
    onInputKeyDown={event => {
      if (!open || search || available.length < 2 || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      event.preventDefault()
      const direction = event.key === 'ArrowRight' ? 1 : -1
      setFilter(filters[(filters.indexOf(filter) + direction + filters.length) % filters.length])
    }}
    onOpenChange={next => { setOpen(next); if (!next) { setFilter('all'); setSearch('') } }}
    onSelect={(_, option) => onSelect(option.target)} onClear={() => onSelect({ mode: 'session' })}
    notFoundContent={<div className={styles.empty}>{empty}</div>}
    popupRender={menu => <>
      {all.length > 0 && <div className={styles.filters} onMouseDown={event => event.preventDefault()}>
        {available.length > 1 ? filters.map(kind =>
          <button key={kind} type="button" tabIndex={-1} aria-pressed={filter === kind} onClick={() => setFilter(kind)}>
            {names[kind]}{kind !== 'all' && <span>{groups[kind].length}</span>}
          </button>) : <span>{names[available[0]]} · {all.length}</span>}
        {loading && !!options.length && <span className={styles.refresh} role="status" aria-label={t('desktopWorkflow.sources.loading')}><Spin size="small" /></span>}
      </div>}
      {/* 仅切换分类时重置虚拟列表，使可见位置与键盘高亮同步。 */}
      <Fragment key={filter}>{menu}</Fragment>
      {!!items.length && failed && <div className={styles.footer}>{failure}</div>}
    </>}
    optionRender={({ data }) => {
      const Icon = icons[data.kind]
      const host = data.target.host?.host
      const hostName = data.session?.profile_name && data.session.host_name !== data.session.profile_name ? data.session.host_name : undefined
      return <div className={styles.row} data-kind={data.kind}>
        <span className={styles.icon}><Icon size={15} aria-hidden /></span>
        <span className={styles.name} title={data.label}>{data.label}</span>
        {hostName && <small className={styles.host} title={hostName}>{hostName}</small>}
        {host?.window_state === 'minimized' ? <small>{t('desktopWorkflow.windows.presentation.minimized')}</small>
          : host?.foreground && <small className={styles.foreground}>{t('desktopWorkflow.windows.foreground.active')}</small>}
        {data.readOnly && <small>{t('desktopWorkflow.windows.readOnly')}</small>}
      </div>
    }} />
}
