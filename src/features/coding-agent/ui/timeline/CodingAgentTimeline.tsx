import { useEffect, useMemo, useRef } from 'react'
import { Button, Empty, Alert, Spin } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'
import { codingAgentSourceKey } from '#common/coding-agent'
import { codingAgentTimelineBlocks, codingAgentResponseParts } from '../../model/timeline'
import { CodingAgentMessage, type CodingAgentMessageContext } from './CodingAgentMessage'
import { CodingAgentProcess } from './CodingAgentProcess'
import { CodingAgentFileChanges } from './CodingAgentFileChanges'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentTimeline({ history, reading, older, activeTurn, running, status, failedTurn, processViews, ...context }: CodingAgentMessageContext & {
  history?: CodingAgentHistoryWindow; reading: boolean; older: () => Promise<void>; activeTurn?: string; running?: boolean; status?: string; failedTurn?: string; processViews?: Map<string, boolean>
}) {
  const { t } = useTranslation(), root = useRef<HTMLDivElement>(null), following = useRef(true)
  const blocks = useMemo(() => codingAgentTimelineBlocks(history?.items ?? []), [history?.items])
  useEffect(() => { if (following.current && root.current) root.current.scrollTop = root.current.scrollHeight }, [history])
  async function loadOlder() {
    const el = root.current, height = el?.scrollHeight ?? 0, top = el?.scrollTop ?? 0
    following.current = false
    await older()
    requestAnimationFrame(() => { if (el?.isConnected) el.scrollTop = top + el.scrollHeight - height })
  }
  return <div ref={root} className={styles.timeline} onScroll={() => { const el = root.current; if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64 }}>
    <div className={styles.column}>
      {history?.next_cursor && <Button block type="text" loading={reading} onClick={() => void loadOlder()}>{t('codingAgent.older')}</Button>}
      {(history?.truncated || history?.evicted) && <Alert type="info" title={t('codingAgent.trimmed')} />}
      {!history?.items.length && !reading && <div className={styles.empty}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.empty')} /></div>}
      {blocks.map(block => {
        const { segments, hasFinal } = codingAgentResponseParts(block.items)
        const active = (block.turn === activeTurn || !activeTurn && block === blocks[blocks.length - 1]) && !!running
        const failed = block.turn === failedTurn || block.turn === activeTurn && ['failed', 'interrupted', 'cancelled', 'uncertain', 'systemError'].includes(status ?? '') || block.items.some(item => ['failed', 'error', 'interrupted', 'cancelled'].includes(item.status ?? ''))
        const files = block.items.filter(item => !!item.files?.length)
        return <div key={block.key} className={styles.turn} data-user={block.user}>
          {!block.user && segments.map(segment => {
            const viewKey = `${codingAgentSourceKey(context.scope)}\0${context.session}\0${block.key}:${segment.key}`
            return segment.process ? <CodingAgentProcess key={segment.key} items={segment.items} active={active} collapsible={!active && !failed && hasFinal && !block.items.some(item => item.status === 'inProgress')} filesOutside={hasFinal} expanded={processViews?.get(viewKey)} onExpand={expanded => {
              if (!processViews) return
              processViews.delete(viewKey); processViews.set(viewKey, expanded)
              while (processViews.size > 256) processViews.delete(processViews.keys().next().value!)
            }} {...context} /> : <CodingAgentMessage key={segment.key} item={segment.items[0]} {...context} />
          })}
          {hasFinal && files.map(item => <CodingAgentFileChanges key={item.id} files={item.files!} truncated={item.truncated} />)}
          {block.user && block.items.map(item => <CodingAgentMessage key={item.id} item={item} {...context} />)}
        </div>
      })}
      {reading && <div className={styles.loading}><Spin size="small" /><span>{t('codingAgent.loading')}</span></div>}
    </div>
  </div>
}
