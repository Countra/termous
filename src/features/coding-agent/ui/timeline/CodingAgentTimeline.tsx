import { useMemo } from 'react'
import { Empty } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'
import { codingAgentSourceKey } from '#common/coding-agent'
import { codingAgentTimelineBlocks, codingAgentResponseParts, codingAgentViewPrefix, isCodingAgentTurnBetweenOutputs } from '../../model/timeline'
import { turnPresentations, formatWorkDuration } from '../../model/turnPresentation'
import { CodingAgentWork } from './CodingAgentWork'
import { finalFileChanges } from '../../model/fileChanges'
import { ArrowDown, LoaderCircle } from 'lucide-react'
import { useTimelineScroll } from './useTimelineScroll'
import { CodingAgentMessage } from './CodingAgentMessage'
import type { CodingAgentMessageContext } from './messageContext'
import { CodingAgentImageView } from './CodingAgentImageView'
import { CodingAgentCompaction } from './CodingAgentCompaction'
import { CodingAgentProcess } from './CodingAgentProcess'
import { CodingAgentFileChanges } from './CodingAgentFileChanges'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentTimeline({ history, reading, older, newer, latest, processViews, showReasoningSummaries = false, awaitingTurn = false, activeTurnId, ...context }: CodingAgentMessageContext & {
  history?: CodingAgentHistoryWindow; reading: boolean; older: () => Promise<void>; newer?: () => Promise<void>; latest?: () => void; processViews?: Map<string, boolean>; showReasoningSummaries?: boolean
  awaitingTurn?: boolean; activeTurnId?: string
}) {
  const { t, i18n } = useTranslation()
  const scroll = useTimelineScroll(history, reading, older, newer, latest)
  const blocks = useMemo(() => codingAgentTimelineBlocks(history?.items ?? []), [history?.items])
  const turns = useMemo(() => turnPresentations(history?.items ?? [], history?.turns, history?.latestEvicted), [history?.items, history?.turns, history?.latestEvicted])
  const summaries = useMemo(() => finalFileChanges(blocks, turns), [blocks, turns])
  const responses = useMemo(() => {
    const lastWork = new Map<string, string>()
    const rows = blocks.map(block => {
      const answer = turns.get(block.turn)?.answer
      const segments = block.kind === 'response' ? codingAgentResponseParts(block.items, showReasoningSummaries) : []
      const work = segments.filter(segment => segment.items[0] !== answer)
      if (work.length) lastWork.set(block.turn, block.key)
      return { block, segments, work }
    })
    return { rows, lastWork }
  }, [blocks, turns, showReasoningSummaries])
  const activeTurn = activeTurnId ? history?.turns?.find(turn => turn.id === activeTurnId) : undefined
  const thinking = !history?.latestEvicted && (activeTurnId
    ? (!activeTurn || activeTurn.status === 'inProgress') && !turns.get(activeTurnId)?.completed
      && isCodingAgentTurnBetweenOutputs(history?.items ?? [], activeTurnId)
    : awaitingTurn)
  return <div className={styles.viewport}><div ref={scroll.ref} className={styles.timeline} tabIndex={0} role="region" aria-label={t('codingAgent.history')} aria-busy={reading}
    onScroll={scroll.onScroll} onWheel={event => { if (event.deltaY !== 0 && event.target instanceof Element && event.currentTarget === event.target.closest('[tabindex="0"]')) scroll.scrollEdge(event.deltaY < 0 ? 'older' : 'newer') }}
    onKeyDown={event => { if (event.target !== event.currentTarget) return; if (['Home', 'PageUp', 'ArrowUp'].includes(event.key)) scroll.scrollEdge('older'); else if (['End', 'PageDown', 'ArrowDown'].includes(event.key)) scroll.scrollEdge('newer') }}>
    <div ref={scroll.content} className={styles.column}>
      {!history?.items.length && !reading && !thinking && <div className={styles.empty}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.empty')} /></div>}
      {responses.rows.map(({ block, segments, work }) => {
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
          return segment.kind === 'image'
            ? <CodingAgentImageView key={segment.key} items={segment.items} {...props} {...context} />
            : <CodingAgentProcess key={segment.key} items={segment.items} turnStatus={turn?.status} {...props} {...context} />
        }
        const answerIndex = answer ? segments.findIndex(segment => segment.items[0] === answer) : -1
        function renderWork(parts: typeof work, last: boolean) {
          if (!parts.length) return null
          const end = parts[parts.length - 1].key
          const duration = turn?.duration
          const label = last && duration !== undefined && responses.lastWork.get(block.turn) === block.key
            ? t('codingAgent.workedFor', { duration: formatWorkDuration(duration, i18n?.language) }) : t('codingAgent.workDetails')
          return <CodingAgentWork completed={!!turn?.completed} label={label} anchor={JSON.stringify(['work', block.turn, end])} {...disclosure('work', end)}>
            {parts.map(renderPart)}
          </CodingAgentWork>
        }
        return <div key={block.key} className={styles.turn} data-user={user}>
          {renderWork(answerIndex < 0 ? work : segments.slice(0, answerIndex), answerIndex < 0 || answerIndex === segments.length - 1)}
          {answerIndex >= 0 && renderPart(segments[answerIndex])}
          {answerIndex >= 0 && renderWork(segments.slice(answerIndex + 1), true)}
          {files && <CodingAgentFileChanges files={files} />}
          {user && block.items.map(item => <CodingAgentMessage key={item.id} item={item} {...context} />)}
        </div>
      })}
      {thinking && <div className={styles.thinking} role="status">{t('codingAgent.thinking')}</div>}
      {history?.latestEvicted && <div ref={scroll.end} aria-hidden="true" />}
    </div>
    </div>
    {reading && <div className={styles.loading} role="status" aria-label={t('codingAgent.loading')}><LoaderCircle size={14} strokeWidth={1.75} aria-hidden="true" /></div>}
    {(scroll.away || history?.latestEvicted) && <button type="button" className={styles.jump} aria-label={t('codingAgent.jumpToLatest')} onClick={scroll.toBottom}><ArrowDown size={16} /></button>}
  </div>
}
