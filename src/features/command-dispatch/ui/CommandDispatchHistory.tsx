import { Input, Tooltip, type InputRef } from 'antd'
import { Check, History, Search } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandDispatchTask } from '#entities/command-dispatch'
import { FilterPopover } from '#shared/ui'
import { useCommandPopoverSpace } from './useCommandPopoverSpace'
import styles from './CommandDispatchHistory.module.scss'

interface CommandDispatchHistoryProps {
  tasks: CommandDispatchTask[]
  selectedTaskId?: string
  onSelect: (taskId: string) => void
}

export function CommandDispatchHistory({ tasks, selectedTaskId, onSelect }: CommandDispatchHistoryProps) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const space = useCommandPopoverSpace(triggerRef, open)
  const searchRef = useRef<InputRef>(null)
  const closeAndFocusTrigger = () => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }
  const handleEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (!open || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    closeAndFocusTrigger()
  }
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filtered = normalizedQuery ? tasks.filter(task => matchesHistory(task, normalizedQuery)) : tasks
  const timeFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.language, {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }), [i18n.language])
  const formatTime = (value: string) => {
    const date = new Date(value)
    return Number.isFinite(date.getTime())
      ? timeFormatter.format(date)
      : ''
  }
  return (
    <FilterPopover
      placement="topRight"
      open={open}
      onOpenChange={setOpen}
      afterOpenChange={visible => {
        if (visible && document.activeElement === triggerRef.current) searchRef.current?.focus({ preventScroll: true })
      }}
      content={
        <section className={styles.panel} style={{ maxHeight: space }} aria-label={t('commandDispatch.taskList')} onKeyDown={handleEscape}>
          <div className={styles.toolbar}>
            <header className={styles.header}>
              <span className={styles.heading}><History size={14} aria-hidden="true" /><strong>{t('commandDispatch.taskList')}</strong></span>
              <span className={styles.total}>{normalizedQuery ? `${filtered.length} / ${tasks.length}` : tasks.length}</span>
            </header>
            <Input
              ref={searchRef}
              className={styles.search}
              prefix={<Search size={13} aria-hidden="true" />}
              value={query}
              allowClear
              placeholder={t('commandDispatch.searchHistory')}
              aria-label={t('commandDispatch.searchHistory')}
              onChange={event => setQuery(event.target.value)}
            />
          </div>
          <div className={styles.list}>
            {filtered.map(task => (
              <button
                key={task.id}
                type="button"
                className={styles.item}
                aria-current={task.id === selectedTaskId ? 'true' : undefined}
                onClick={() => {
                  onSelect(task.id)
                  closeAndFocusTrigger()
                }}
              >
                <span className={styles.command}>
                  <code title={task.command}>{task.command}</code>
                  <Check size={13} className={styles.check} aria-hidden="true" />
                </span>
                <span className={styles.meta}>
                  <span data-status={task.status}>{t(`commandDispatch.status.${task.status}`)}</span>
                  <HistoryContext task={task} />
                  <time dateTime={task.created_at}>{formatTime(task.created_at)}</time>
                </span>
              </button>
            ))}
            {!filtered.length ? <p className={styles.empty}>{t('commandDispatch.noHistoryMatches')}</p> : null}
          </div>
        </section>
      }
    >
      <Tooltip title={open ? null : `${t('commandDispatch.taskList')} · ${tasks.length}`} trigger={['hover', 'focus']}>
        <button ref={triggerRef} type="button" className={styles.trigger} aria-expanded={open}
          aria-label={t('commandDispatch.taskList')} onKeyDownCapture={handleEscape}>
          <History size={15} aria-hidden="true" />
        </button>
      </Tooltip>
    </FilterPopover>
  )
}

function HistoryContext({ task }: { task: CommandDispatchTask }) {
  const { t } = useTranslation()
  const single = task.targets.length === 1 ? task.targets[0] : undefined
  const target = single?.session_name || single?.host_name || single?.endpoint
  const mode = single?.execution_mode ?? task.execution_mode
  const context = single?.environment
    ? single.environment.name || t('commandDispatch.environment.temporary')
    : !single && task.targets.some(item => item.environment) ? t('commandDispatch.environment.configured')
    : mode ? t(`commandDispatch.environment.${mode}`) : ''
  const label = [target || t('commandDispatch.targetCount', { count: task.total_targets }), context].filter(Boolean).join(' · ')
  return <span className={styles.details} title={label}>{label}</span>
}

function matchesHistory(task: CommandDispatchTask, query: string) {
  const matches = (value?: string) => value?.toLocaleLowerCase().includes(query)
  return matches(task.command) || task.targets.some(target => matches(target.session_name)
    || matches(target.host_name) || matches(target.endpoint) || matches(target.environment?.name))
}
