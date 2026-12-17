import { useContext, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceEmptyState } from '#shared/ui'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'
import { codingAgentSourceKey, type CodingAgentFailure } from '#common/coding-agent'
import { codingAgentViewPrefix, isCodingAgentTurnBetweenOutputs } from '../../model/timeline'
import { turnPresentations, formatWorkDuration } from '../../model/turnPresentation'
import { CodingAgentWork } from './CodingAgentWork'
import { finalFileChanges } from '../../model/fileChanges'
import { ArrowDown, ChevronDown, ChevronUp, LoaderCircle, MessageSquareCode, RotateCw } from 'lucide-react'
import { useTimelineScroll } from './useTimelineScroll'
import { useTimelineGroups } from './useTimelineGroups'
import { CodingAgentMessage } from './CodingAgentMessage'
import type { CodingAgentMessageContext } from './messageContext'
import { CodingAgentRemoteFilePreview } from './messageContext'
import { CodingAgentImageView } from './CodingAgentImageView'
import { CodingAgentCompaction } from './CodingAgentCompaction'
import { CodingAgentProcess } from './CodingAgentProcess'
import { CodingAgentQuestionStep } from './CodingAgentQuestionStep'
import { CodingAgentFileChanges } from './CodingAgentFileChanges'
import { CodingAgentTurnFailure } from './CodingAgentTurnFailure'
import { CodingAgentSubagentActivity } from '../subagents/CodingAgentSubagentActivity'
import { CodingAgentActivityText } from './CodingAgentActivityText'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentTimeline({ history, reading, older, olderStatus, newer, latest, processViews, showReasoningSummaries = false, awaitingTurn = false, activeTurnId, failure, failed, emptyDescription, canCompose, historyUnavailable, ...context }: CodingAgentMessageContext & {
  history?: CodingAgentHistoryWindow; reading: boolean; older: () => Promise<void>; newer?: () => Promise<void>; latest?: () => void; processViews?: Map<string, boolean>; showReasoningSummaries?: boolean
  awaitingTurn?: boolean; activeTurnId?: string; failure?: CodingAgentFailure; failed?: boolean
  emptyDescription?: string
  canCompose?: boolean
  historyUnavailable?: boolean
  olderStatus?: 'loading' | 'failed'
}) {
  const { t, i18n } = useTranslation()
  const previewFile = useContext(CodingAgentRemoteFilePreview)
  const scroll = useTimelineScroll(history, reading, older, newer, latest)
  const { blocks, rows } = useTimelineGroups(history?.items, showReasoningSummaries)
  const turns = useMemo(() => turnPresentations(history?.items ?? [], history?.turns, history?.latestEvicted), [history?.items, history?.turns, history?.latestEvicted])
  const summaries = useMemo(() => finalFileChanges(blocks, turns), [blocks, turns])
  const lastWork = useMemo(() => {
    const result = new Map<string, string>()
    for (const { block, segments } of rows) {
      const answer = turns.get(block.turn)?.answer
      for (const segment of segments) {
        if (segment.kind !== 'subagent' && segment.items[0] !== answer && segment.items[0].kind !== 'plan') result.set(block.turn, segment.key)
      }
    }
    return result
  }, [rows, turns])
  const activeTurn = activeTurnId ? history?.turns?.find(turn => turn.id === activeTurnId) : undefined
  const currentFailure = activeTurnId && failure?.turn_id !== activeTurnId ? undefined : failure
  const showFailure = !history?.latestEvicted && !awaitingTurn && (!!currentFailure || (!activeTurnId && !!failed))
  const thinking = !history?.latestEvicted && (activeTurnId
    ? !currentFailure && (!activeTurn || activeTurn.status === 'inProgress') && !turns.get(activeTurnId)?.completed
      && isCodingAgentTurnBetweenOutputs(history?.items ?? [], activeTurnId)
    : awaitingTurn)
  const lastRow = rows[rows.length - 1]
  const lastSegment = lastRow?.segments[lastRow.segments.length - 1]
  // 只更新活动轮次末尾的工具组，避免跨越正文或后续用户输入回改旧摘要。
  const thinkingProcess = thinking && lastRow?.block.turn === activeTurnId && lastSegment?.kind === 'process' ? lastSegment : undefined
  const timelineRows: ReactNode[] = rows.map(({ block, segments }) => {
    const user = block.kind === 'user'
    if (!user && !segments.length) return null
    const files = summaries.get(block.key)
    const turn = turns.get(block.turn)
    // 旧历史可能保留未收尾的工具状态，动效只跟随当前活动轮次。
    const live = !history?.latestEvicted && block.turn === activeTurnId && !currentFailure && !failed
    const answer = turn?.answer
    function disclosure(kind: string, id: string) {
      const key = `${codingAgentViewPrefix(codingAgentSourceKey(context.scope), context.session)}${JSON.stringify([block.turn, kind, id])}`
      return { expanded: processViews?.get(key), onExpand(expanded: boolean) {
        if (expanded) scroll.holdPosition()
        if (!processViews) return
        processViews.delete(key); processViews.set(key, expanded)
        if (processViews.size > 256) processViews.delete(processViews.keys().next().value!)
      } }
    }
    function renderPart(segment: typeof segments[number]) {
      if (segment.kind === 'subagent') return <CodingAgentSubagentActivity key={segment.key} items={segment.items} />
      if (segment.kind === 'compaction') return <CodingAgentCompaction key={segment.key} item={segment.items[0]} turn={turn} />
      if (segment.kind === 'message') return <CodingAgentMessage key={segment.key} item={segment.items[0]} finalAnswer={segment.items[0] === answer} {...context} />
      const props = disclosure('activity', segment.key)
      if (segment.kind === 'question') return <CodingAgentQuestionStep key={segment.key} item={segment.items[0]} {...props} />
      const anchor = JSON.stringify([block.turn, segment.key])
      return segment.kind === 'image'
        ? <CodingAgentImageView key={segment.key} anchor={anchor} items={segment.items} {...props} {...context} />
        : <CodingAgentProcess key={segment.key} anchor={anchor} items={segment.items}
          turnStatus={turn?.completed ? 'completed' : turn?.status} live={live} thinking={segment === thinkingProcess} {...props} {...context} />
    }
    const rows: ReactNode[] = []
    let work: typeof segments = []
    function flushWork() {
      const end = work[work.length - 1]?.key
      if (end === undefined) return
      const duration = turn?.duration
      const label = duration !== undefined && lastWork.get(block.turn) === end
        ? t('codingAgent.workedFor', { duration: formatWorkDuration(duration, i18n?.language) }) : t('codingAgent.workDetails')
      rows.push(<CodingAgentWork key={`work:${end}`} completed={!!turn?.completed} label={label} anchor={JSON.stringify(['work', block.turn, end])} {...disclosure('work', end)}>
        {work.map(renderPart)}
      </CodingAgentWork>)
      work = []
    }
    // 原生方案和最终回复保持可见，工作过程按它们在时间线中的位置收拢。
    for (const segment of segments) {
      if (segment.kind === 'subagent' || segment.items[0] === answer || segment.items[0].kind === 'plan') {
        flushWork()
        rows.push(renderPart(segment))
      } else work.push(segment)
    }
    flushWork()
    return <div key={block.key} className={styles.turn} data-user={user}>
      {rows}
      {files && <CodingAgentFileChanges {...files} {...context} preview={previewFile && (path => {
        const item = history?.items.find(item => item.turn_id === block.turn && item.files?.some(file => file.path === path))
        if (item) previewFile(block.turn, item.id, path)
      })}/>}
      {user && block.items.map(item => <CodingAgentMessage key={item.id} item={item} {...context} />)}
    </div>
  })
  if (showFailure) {
    // 浏览较早的分页时不跳动；在最新窗口按原生轮次放置节点，尚无正文时仍保留错误提示。
    let position = timelineRows.length
    if (currentFailure?.turn_id) {
      for (let index = rows.length - 1; index >= 0; index--) {
        if (rows[index].block.turn !== currentFailure.turn_id) continue
        position = index + 1
        break
      }
    }
    timelineRows.splice(position, 0, <CodingAgentTurnFailure key={`failure:${currentFailure?.turn_id || context.session}`} failure={currentFailure}
      onExpand={expanded => { if (expanded) scroll.holdPosition() }} />)
  }
  const hasOlder = !!history?.next_cursor || !!history?.paging?.older.length
  const empty = !!history && !hasOlder && !history.latestEvicted && !reading && !thinking && !showFailure && !historyUnavailable && !timelineRows.some(Boolean)
  const showPrompt = canCompose && !emptyDescription && !history?.items.length
  return <div className={styles.viewport}><div ref={scroll.ref} className={styles.timeline} data-empty={empty || undefined} tabIndex={0} role="region" aria-label={t('codingAgent.history')} aria-busy={reading}
    onScroll={scroll.onScroll} onWheel={event => { if (event.deltaY !== 0 && event.target instanceof Element && event.currentTarget === event.target.closest('[tabindex="0"]')) scroll.scrollEdge(event.deltaY < 0 ? 'older' : 'newer') }}
    onKeyDown={event => { if (event.target !== event.currentTarget) return; if (['Home', 'PageUp', 'ArrowUp'].includes(event.key)) scroll.scrollEdge('older'); else if (['End', 'PageDown', 'ArrowDown'].includes(event.key)) scroll.scrollEdge('newer') }}>
    <div ref={scroll.content} className={styles.column}>
      {hasOlder && <button type="button" className={styles['page-link']} disabled={reading}
        aria-live="polite" onClick={() => scroll.loadPage('older')}>
        {olderStatus === 'loading' ? <LoaderCircle className={styles.spinner} size={14} aria-hidden="true" /> : olderStatus === 'failed' ? <RotateCw size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        {t(olderStatus === 'loading' ? 'codingAgent.loadingOlderHistory' : olderStatus === 'failed' ? 'codingAgent.retryOlderHistory' : 'codingAgent.loadOlderHistory')}
      </button>}
      {empty && <WorkspaceEmptyState className={styles.empty} icon={<MessageSquareCode size={24} strokeWidth={1.65} aria-hidden="true" />}
        title={emptyDescription ?? t(showPrompt ? 'codingAgent.emptyTitle' : 'codingAgent.empty')}
        description={showPrompt ? t('codingAgent.emptyHint') : undefined} />}
      {timelineRows}
      {thinking && !thinkingProcess && <div className={styles.thinking} role="status">
        <CodingAgentActivityText>{t('codingAgent.thinking')}</CodingAgentActivityText>
      </div>}
      {newer && history?.latestEvicted && <button type="button" className={styles['page-link']} disabled={reading}
        onClick={() => scroll.loadPage('newer')}><ChevronDown size={14} aria-hidden="true" />{t('codingAgent.loadNewerHistory')}</button>}
    </div>
    </div>
    {reading && olderStatus !== 'loading' && <div className={styles.loading} role="status" aria-label={t('codingAgent.loading')}><LoaderCircle size={14} strokeWidth={1.75} aria-hidden="true" /></div>}
    {(scroll.away || history?.latestEvicted) && <button type="button" className={styles.jump} aria-label={t('codingAgent.jumpToLatest')} onClick={scroll.toBottom}><ArrowDown size={16} /></button>}
  </div>
}
