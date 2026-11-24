import { Modal, Tooltip } from 'antd'
import { ChevronRight, CircleX, CornerDownLeft, LoaderCircle, NotebookText, Search, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { SearchGateway, SearchItem, SearchMatch, SearchTarget } from '#common/contracts'
import { modalSurfaceStyles } from '#shared/ui'
import { useAppSearch } from '../model/useAppSearch'
import styles from './AppSearchDialog.module.scss'

interface Props {
  api: SearchGateway
  open: boolean
  epoch: number
  close: () => void
  beginSelection: () => boolean
  openMatch: (target: SearchTarget, match: SearchMatch, query: string) => void
}

type SearchChoice = { key: string; id: string; target: SearchTarget; match: SearchMatch }
type SearchGroup = { key: string; labelId: string; item: SearchItem; choices: SearchChoice[] }
type Selection = { target: SearchTarget; match: SearchMatch; query: string }

export function AppSearchDialog({ api, open, epoch, close, beginSelection, openMatch }: Props) {
  const { t } = useTranslation()
  const field = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const pending = useRef<Selection>(null)
  const composing = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const listEnd = useRef<HTMLDivElement>(null)
  const resultsId = useId()
  const { page, failed, loadingMore, more, retry } = useAppSearch(api, open, query, epoch)
  const {groups, choices} = useMemo(() => {
    const groups = groupMatches(page?.items ?? [], resultsId)
    return {groups, choices: groups.flatMap(group => group.choices)}
  }, [page?.items, resultsId])
  const hasMore = Boolean(page?.next_cursor)
  const indexing = page?.state === 'indexing'
  const selectedIndex = Math.max(0, choices.findIndex(choice => choice.key === selected))
  const selectedChoice = choices[selectedIndex]

  function changed(text: string) {
    setValue(text)
    const nextQuery = text.trim()
    if (composing.current || nextQuery === query) return
    setQuery(nextQuery)
    setSelected(undefined)
    if (list.current) list.current.scrollTop = 0
  }

  function choose(choice: SearchChoice) {
    if (pending.current || composing.current || !beginSelection()) return
    setSelected(choice.key)
    pending.current = { target: choice.target, match: choice.match, query }
  }

  function reveal(choice: SearchChoice) {
    list.current?.ownerDocument.getElementById(choice.id)?.scrollIntoView?.({ block: 'nearest' })
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229 || !selectedChoice) return
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const down = event.key === 'ArrowDown'
      const next = selectedIndex + (down ? 1 : -1)
      const choice = choices[next]
      if (choice) {
        setSelected(choice.key)
        reveal(choice)
      }
      if (down && next >= choices.length - 1 && hasMore && !failed) void more()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(selectedChoice)
    }
  }

  function afterOpenChange(visible: boolean) {
    if (!visible) return
    field.current?.focus({ preventScroll: true })
    if (selected && selectedChoice) reveal(selectedChoice)
  }

  // 关闭过渡完成后才交给页面导航，避免叠加草稿确认弹窗。
  function afterClose() {
    composing.current = false
    const choice = pending.current
    pending.current = null
    if (choice) openMatch(choice.target, choice.match, choice.query)
  }

  useEffect(() => {
    if (open) field.current?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    const end = listEnd.current
    if (!open || !end || !hasMore || failed || loadingMore || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void more()
    }, { root: list.current, rootMargin: '0px 0px 96px' })
    observer.observe(end)
    return () => {
      observer.disconnect()
      observer.takeRecords()
    }
  }, [open, hasMore, failed, loadingMore, more])

  function dismiss() {
    if (!composing.current) close()
  }

  function onEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    close()
  }

  function clear() {
    changed('')
    field.current?.focus({ preventScroll: true })
  }

  function retryFromField() {
    field.current?.focus({ preventScroll: true })
    if (hasMore) void more()
    else retry()
  }

  const view = !query ? 'empty' : failed && !hasMore ? 'failed' : page?.state ?? 'loading'
  const emptyMessage = view === 'ready' || view === 'stale' ? 'noMatch' : view

  return (
    <Modal
      open={open} title={t('appSearch.title')} footer={null} width={700}
      closable={false} keyboard={false} onCancel={dismiss} afterOpenChange={afterOpenChange} afterClose={afterClose}
      rootClassName={modalSurfaceStyles.root} wrapClassName={styles.overlay} className={styles.modal}
      classNames={{ header: styles['dialog-title'], container: styles.surface }}
      wrapProps={{ onKeyDown: onEscape }}
    >
      <div className={styles.dialog} data-termous-shortcut-exclusive="true">
        <div className={styles['search-bar']}>
          <Search className={styles['search-icon']} size={19} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={field} className={styles.field} value={value} aria-label={t('appSearch.placeholder')}
            placeholder={t('appSearch.placeholder')} maxLength={256} autoComplete="off" spellCheck={false}
            role="combobox" aria-autocomplete="list" aria-expanded={open && !!selectedChoice}
            aria-controls={selectedChoice ? resultsId : undefined} aria-activedescendant={open ? selectedChoice?.id : undefined}
            onKeyDown={onKeyDown}
            onCompositionStart={() => { composing.current = true }}
            onCompositionEnd={event => { composing.current = false; changed(event.currentTarget.value) }}
            onChange={event => changed(event.target.value)}
          />
          {value && <Tooltip title={t('appSearch.clear')} placement="bottom">
            <button type="button" className={styles['icon-button']} aria-label={t('appSearch.clear')} onClick={clear}>
              <CircleX size={15} aria-hidden="true" />
            </button>
          </Tooltip>}
          <Tooltip title={t('appSearch.close')} placement="bottom">
            <button type="button" className={styles['icon-button']} aria-label={t('appSearch.close')} onClick={dismiss}>
              <X size={17} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
        {groups.length > 0 && <div className={styles['results-bar']}>
          <span>{t('notes.title')}</span>
          {indexing && <span className={styles['index-status']} role="status">
            <LoaderCircle className={styles.spinner} size={13} aria-hidden="true" />{t('appSearch.indexing')}
          </span>}
        </div>}
        <div ref={list} className={styles.results}>
          {groups.length > 0 ? (
            <SearchResults groups={groups} id={resultsId} selected={selectedChoice?.key} choose={choose} />
          ) : (
            <div className={styles['empty-state']}>
              <div className={styles['state-message']} role="status">
                {view === 'empty' && <NotebookText size={17} aria-hidden="true" />}
                {(view === 'loading' || indexing) && <LoaderCircle className={styles.spinner} size={16} aria-hidden="true" />}
                {t(`appSearch.${emptyMessage}`)}
              </div>
              {(view === 'failed' || view === 'unavailable') && (
                <button type="button" className={styles['text-button']} onClick={retryFromField}>{t('appSearch.retry')}</button>
              )}
            </div>
          )}
          {hasMore && <div ref={listEnd} className={styles['list-end']}>
            {loadingMore && <div className={styles['more-row']} role="status">
              <LoaderCircle className={styles.spinner} size={13} aria-hidden="true" />{t('appSearch.loadingMore')}
            </div>}
            {(failed || (!loadingMore && typeof IntersectionObserver === 'undefined')) && <div className={styles['more-row']}>
              {failed && <span role="status">{t('appSearch.moreFailed')}</span>}
              <button type="button" className={styles['text-button']} onClick={retryFromField}>
                {t(failed ? 'appSearch.retry' : 'appSearch.more')}
              </button>
            </div>}
          </div>}
        </div>
        <div className={styles.keys}>
          {choices.length > 0 && <>
            <span><kbd>↑</kbd><kbd>↓</kbd>{t('appSearch.keyboardMove')}</span>
            <span><kbd>Enter</kbd>{t('appSearch.keyboardOpen')}</span>
          </>}
          <span className={styles['key-dismiss']}><kbd>Esc</kbd>{t('appSearch.keyboardClose')}</span>
        </div>
      </div>
    </Modal>
  )
}

function groupMatches(items: SearchItem[], resultsId: string): SearchGroup[] {
  return items.flatMap((item, groupIndex) => {
    if (item.matches.length === 0) return []
    const key = JSON.stringify([item.target.type, item.target.id])
    const labelId = `${resultsId}-group-${groupIndex}`
    const choices = item.matches.map((match, index): SearchChoice => {
      const location = match.note
      const position = location
        ? `${location.body_digest}:${location.block.start}:${location.block.end}:${location.visible.start}`
        : index
      return { key: `${key}:${position}`, id: `${labelId}-match-${index}`, target: item.target, match }
    })
    return [{ key, labelId, item, choices }]
  })
}

function SearchResults({ groups, id, selected, choose }: {
  groups: SearchGroup[]
  id: string
  selected?: string
  choose: (choice: SearchChoice) => void
}) {
  const { t } = useTranslation()
  return (
    <div id={id} className={styles.list} role="listbox" aria-label={t('appSearch.results')}>
      {groups.map(({ key, labelId, item, choices }) => <div key={key} role="group" aria-labelledby={labelId} className={styles.document}>
        <div className={styles['document-header']}>
          <NotebookText className={styles['note-icon']} size={16} strokeWidth={1.8} aria-hidden="true" />
          <div id={labelId} className={styles['document-path']}>
            {item.group && <>
              <span className={styles['group-name']} title={item.group}>{item.group}</span>
              <ChevronRight size={12} aria-hidden="true" />
            </>}
            <span className={styles.title} title={item.title}>{item.title}</span>
          </div>
          <span className={styles.count}>{t('appSearch.matchCount', {count: item.match_count})}</span>
        </div>
        <div className={styles.passages}>
          {choices.map((choice, index) => <button
            key={choice.key} id={choice.id} type="button" role="option" tabIndex={-1}
            aria-selected={choice.key === selected}
            className={styles.passage} onMouseDown={event => event.preventDefault()} onClick={() => choose(choice)}
          >
            <span className={styles.copy}>
              {choice.match.heading && <span className={styles['match-heading']}
                data-repeated={choice.match.heading === choices[index - 1]?.match.heading} title={choice.match.heading}>
                {choice.match.heading}
              </span>}
              <span className={styles.snippet}><HighlightedText match={choice.match} /></span>
            </span>
            <CornerDownLeft className={styles.enter} size={14} aria-hidden="true" />
          </button>)}
        </div>
      </div>)}
    </div>
  )
}

function HighlightedText({match}: {match: SearchMatch}) {
  const {start, end} = match.highlight
  const context = [...match.snippet.slice(0, start)]
  // 窄窗缩短命中前的上下文，常规窗口保留完整摘要。
  const leading = context.slice(0, -24).join('')
  return <>{leading && <span className={styles['wide-context']}>{leading}</span>}
    {context.slice(-24).join('')}<mark>{match.snippet.slice(start, end)}</mark>{match.snippet.slice(end)}</>
}
