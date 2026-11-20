import { useContext, useMemo, type ReactNode } from 'react'
import { Empty } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'
import { codingAgentSourceKey, type CodingAgentFailure } from '#common/coding-agent'
import { codingAgentTimelineBlocks, codingAgentResponseParts, codingAgentViewPrefix, isCodingAgentTurnBetweenOutputs } from '../../model/timeline'
import { turnPresentations, formatWorkDuration } from '../../model/turnPresentation'
import { CodingAgentWork } from './CodingAgentWork'
import { finalFileChanges } from '../../model/fileChanges'
import { ArrowDown, LoaderCircle } from 'lucide-react'
import { useTimelineScroll } from './useTimelineScroll'
import { CodingAgentMessage } from './CodingAgentMessage'
import type { CodingAgentMessageContext } from './messageContext'
import { CodingAgentRemoteFilePreview } from './messageContext'
import { CodingAgentImageView } from './CodingAgentImageView'
import { CodingAgentCompaction } from './CodingAgentCompaction'
import { CodingAgentProcess } from './CodingAgentProcess'
import { CodingAgentQuestionStep } from './CodingAgentQuestionStep'
import { CodingAgentFileChanges } from './CodingAgentFileChanges'
import { CodingAgentTurnFailure } from './CodingAgentTurnFailure'
import activityStyles from './CodingAgentActivity.module.scss'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentTimeline({ history, reading, older, newer, latest, processViews, showReasoningSummaries = false, awaitingTurn = false, activeTurnId, failure, failed, ...context }: CodingAgentMessageContext & {
  history?: CodingAgentHistoryWindow; reading: boolean; older: () => Promise<void>; newer?: () => Promise<void>; latest?: () => void; processViews?: Map<string, boolean>; showReasoningSummaries?: boolean
  awaitingTurn?: boolean; activeTurnId?: string; failure?: CodingAgentFailure; failed?: boolean
}) {
  const { t, i18n } = useTranslation()
  const previewFile = useContext(CodingAgentRemoteFilePreview)
  const scroll = useTimelineScroll(history, reading, older, newer, latest)
  const blocks = useMemo(() => codingAgentTimelineBlocks(history?.items ?? []), [history?.items])
  const turns = useMemo(() => turnPresentations(history?.items ?? [], history?.turns, history?.latestEvicted), [history?.items, history?.turns, history?.latestEvicted])
  const summaries = useMemo(() => finalFileChanges(blocks, turns), [blocks, turns])
  const responses = useMemo(() => {
    const lastWork = new Map<string, string>()
    const rows = blocks.map(block => {
      const answer = turns.get(block.turn)?.answer
      const segments = block.kind === 'response' ? codingAgentResponseParts(block.items, showReasoningSummaries) : []
      for (const segment of segments) {
        if (segment.items[0] !== answer && segment.items[0].kind !== 'plan') lastWork.set(block.turn, segment.key)
      }
      return { block, segments }
    })
    return { rows, lastWork }
  }, [blocks, turns, showReasoningSummaries])
  const activeTurn = activeTurnId ? history?.turns?.find(turn => turn.id === activeTurnId) : undefined
  const currentFailure = activeTurnId && failure?.turn_id !== activeTurnId ? undefined : failure
  const showFailure = !history?.latestEvicted && !awaitingTurn && (!!currentFailure || (!activeTurnId && !!failed))
  const thinking = !history?.latestEvicted && (activeTurnId
    ? !currentFailure && (!activeTurn || activeTurn.status === 'inProgress') && !turns.get(activeTurnId)?.completed
      && isCodingAgentTurnBetweenOutputs(history?.items ?? [], activeTurnId)
    : awaitingTurn)
  const lastRow = responses.rows[responses.rows.length - 1]
  const lastSegment = lastRow?.segments[lastRow.segments.length - 1]
  // 只更新活动轮次末尾的工具组，避免跨越正文或后续用户输入回改旧摘要。
  const thinkingProcess = thinking && lastRow?.block.turn === activeTurnId && lastSegment?.kind === 'process' ? lastSegment : undefined
  const timelineRows: ReactNode[] = responses.rows.map(({ block, segments }) => {
    const user = block.kind === 'user'
    if (!user && !segments.length) return null
    const files = summaries.get(block.key)
    const turn = turns.get(block.turn)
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
      if (segment.kind === 'compaction') return <CodingAgentCompaction key={segment.key} item={segment.items[0]} turn={turn} />
      if (segment.kind === 'message') return <CodingAgentMessage key={segment.key} item={segment.items[0]} finalAnswer={segment.items[0] === answer} {...context} />
      const props = disclosure('activity', segment.key)
      if (segment.kind === 'question') return <CodingAgentQuestionStep key={segment.key} item={segment.items[0]} {...props} />
      return segment.kind === 'image'
        ? <CodingAgentImageView key={segment.key} items={segment.items} {...props} {...context} />
        : <CodingAgentProcess key={segment.key} items={segment.items} turnStatus={turn?.status} thinking={segment === thinkingProcess} {...props} {...context} />
    }
    const rows: ReactNode[] = []
    let work: typeof segments = []
    function flushWork() {
      const end = work[work.length - 1]?.key
      if (end === undefined) return
      const duration = turn?.duration
      const label = duration !== undefined && responses.lastWork.get(block.turn) === end
        ? t('codingAgent.workedFor', { duration: formatWorkDuration(duration, i18n?.language) }) : t('codingAgent.workDetails')
      rows.push(<CodingAgentWork key={`work:${end}`} completed={!!turn?.completed} label={label} anchor={JSON.stringify(['work', block.turn, end])} {...disclosure('work', end)}>
        {work.map(renderPart)}
      </CodingAgentWork>)
      work = []
    }
    // 原生方案和最终回复保持可见，工作过程按它们在时间线中的位置收拢。
    for (const segment of segments) {
      if (segment.items[0] === answer || segment.items[0].kind === 'plan') {
        flushWork()
        rows.push(renderPart(segment))
      } else work.push(segment)
    }
    flushWork()
    return <div key={block.key} className={styles.turn} data-user={user}>
      {rows}
      {files && <CodingAgentFileChanges files={files} preview={previewFile && (path => {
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
      for (let index = responses.rows.length - 1; index >= 0; index--) {
        if (responses.rows[index].block.turn !== currentFailure.turn_id) continue
        position = index + 1
        break
      }
    }
    timelineRows.splice(position, 0, <CodingAgentTurnFailure key={`failure:${currentFailure?.turn_id || context.session}`} failure={currentFailure}
      onExpand={expanded => { if (expanded) scroll.holdPosition() }} />)
  }
  return <div className={styles.viewport}><div ref={scroll.ref} className={styles.timeline} tabIndex={0} role="region" aria-label={t('codingAgent.history')} aria-busy={reading}
    onScroll={scroll.onScroll} onWheel={event => { if (event.deltaY !== 0 && event.target instanceof Element && event.currentTarget === event.target.closest('[tabindex="0"]')) scroll.scrollEdge(event.deltaY < 0 ? 'older' : 'newer') }}
    onKeyDown={event => { if (event.target !== event.currentTarget) return; if (['Home', 'PageUp', 'ArrowUp'].includes(event.key)) scroll.scrollEdge('older'); else if (['End', 'PageDown', 'ArrowDown'].includes(event.key)) scroll.scrollEdge('newer') }}>
    <div ref={scroll.content} className={styles.column}>
      {!history?.items.length && !reading && !thinking && !showFailure && <div className={styles.empty}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.empty')} /></div>}
      {timelineRows}
      {thinking && !thinkingProcess && <div className={`${styles.thinking} ${activityStyles.thinking}`} role="status">{t('codingAgent.thinking')}</div>}
      {history?.latestEvicted && <div ref={scroll.end} aria-hidden="true" />}
    </div>
    </div>
    {reading && <div className={styles.loading} role="status" aria-label={t('codingAgent.loading')}><LoaderCircle size={14} strokeWidth={1.75} aria-hidden="true" /></div>}
    {(scroll.away || history?.latestEvicted) && <button type="button" className={styles.jump} aria-label={t('codingAgent.jumpToLatest')} onClick={scroll.toBottom}><ArrowDown size={16} /></button>}
  </div>
}
