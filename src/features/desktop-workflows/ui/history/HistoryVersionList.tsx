import { Button, Checkbox } from 'antd'
import { ChevronLeft, ChevronRight, LockKeyhole, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { VersionHistory, VersionSummary } from '#entities/desktop-workflow'
import { workflowAuthor } from '../../model/author'
import styles from './HistoryVersionList.module.scss'

interface Props {
  page: VersionHistory
  pageNumber: number
  selected?: number
  checked: number[]
  disabled: boolean
  loading: boolean
  onSelect: (version: number) => void
  onCheck: (versions: number[]) => void
  onPage: (direction: 'older' | 'newer') => void
  onRefresh: () => void
}

function navigate(event: KeyboardEvent<HTMLElement>) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
  const entries = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-version]:enabled')]
  const index = entries.findIndex(entry => entry === event.target)
  if (index < 0) return
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1
    : Math.max(0, Math.min(entries.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)))
  event.preventDefault()
  entries[next]?.focus()
}

export function HistoryVersionList({
  page, pageNumber, selected, checked, disabled, loading, onSelect, onCheck, onPage, onRefresh,
}: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage || i18n?.language || undefined
  const [focused, setFocused] = useState<number>()
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0 }, [pageNumber])
  const eligible = page.protected_count === null ? [] : page.items.filter(item => !item.protected).map(item => item.number)
  const tabStop = focused === page.current.number || page.items.some(item => item.number === focused)
    ? focused : selected ?? page.current.number

  const row = (item: VersionSummary, current = false) => {
    const author = workflowAuthor(item.author, t)
    const name = item.name || t('desktopWorkflow.versionHistory.untitled')
    const time = new Date(item.created_at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
    return <li key={item.number} className={styles.row} data-current={current || undefined}>
      {!current && <div className={styles['check-cell']}>
        {item.protected ? <span className={styles.lock} role="img" aria-label={t('desktopWorkflow.versionHistory.protected')}
          title={t('desktopWorkflow.versionHistory.protectedHint')}><LockKeyhole size={14} aria-hidden /></span>
          : <Checkbox checked={checked.includes(item.number)} disabled={disabled || page.protected_count === null}
            aria-label={t('desktopWorkflow.versionHistory.selectVersion', { version: item.number })}
            onChange={event => onCheck(event.target.checked ? [...checked, item.number] : checked.filter(number => number !== item.number))} />}
      </div>}
      <button type="button" data-version={item.number} className={styles.entry} aria-current={item.number === selected || undefined}
        disabled={disabled} tabIndex={tabStop === item.number ? 0 : -1} onFocus={() => setFocused(item.number)} onClick={() => onSelect(item.number)}>
        <span className={styles.revision} title={`v${item.number}`}>v{item.number}</span>
        <span className={styles.record}>
          <strong className={styles.name} title={name}>{name}</strong>
          <span className={styles.activity}>
            <time dateTime={item.created_at} title={time}>{time}</time>
            <span className={styles.author} title={author}>{author}</span>
          </span>
        </span>
        <ChevronRight className={styles.chevron} size={14} aria-hidden />
      </button>
    </li>
  }

  return <section className={styles.list} data-history-list
    aria-label={t('desktopWorkflow.versionHistory.list')} aria-busy={loading || undefined} onKeyDown={navigate}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined) }}>
    <div className={styles.current}>
      <div className={styles.toolbar}>
        <strong>{t('desktopWorkflow.versionHistory.current')}</strong>
        <Button type="text" size="small" loading={loading} disabled={disabled} icon={<RefreshCw size={14} aria-hidden />}
          title={t('desktopWorkflow.refresh')} aria-label={t('desktopWorkflow.refresh')} onClick={onRefresh} />
      </div>
      <ul className={styles.versions} aria-label={t('desktopWorkflow.versionHistory.current')}>{row(page.current, true)}</ul>
    </div>
    <div className={`${styles.toolbar} ${styles['history-toolbar']}`}>
      <strong>{t('desktopWorkflow.versionHistory.total', { count: page.history_count })}</strong>
      {page.items.length > 0 && <div data-history-select-page>
        <Checkbox checked={eligible.length > 0 && checked.length === eligible.length} disabled={disabled || !eligible.length}
          indeterminate={checked.length > 0 && checked.length < eligible.length} onChange={event => onCheck(event.target.checked ? eligible : [])}>
          {t('desktopWorkflow.versionHistory.selectPage')}
        </Checkbox>
      </div>}
    </div>
    <div className={styles.scroller} ref={scroller} data-history-scroll>
      {page.items.length ? <ul className={styles.versions}>{page.items.map(item => row(item))}</ul>
        : <p className={styles.empty}>{t('desktopWorkflow.versionHistory.empty')}</p>}
    </div>
    {(pageNumber > 1 || page.next_before) && <div className={styles.pager}>
      <Button size="small" type="text" icon={<ChevronLeft size={15} aria-hidden />} aria-label={t('desktopWorkflow.versionHistory.newer')}
        disabled={disabled || pageNumber <= 1} onClick={() => onPage('newer')} />
      <span>{t('desktopWorkflow.versionHistory.page', { page: pageNumber })}</span>
      <Button size="small" type="text" icon={<ChevronRight size={15} aria-hidden />} aria-label={t('desktopWorkflow.versionHistory.older')}
        disabled={disabled || !page.next_before} onClick={() => onPage('older')} />
    </div>}
  </section>
}
