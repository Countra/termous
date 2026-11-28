import { ScanText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import type { TurnPresentation } from '../../model/turnPresentation'
import styles from './CodingAgentTimeline.module.scss'

function compactionLabel(item: CodingAgentItem, turn?: TurnPresentation) {
  if (item.status === 'completed' || item.completed_at_ms) return 'contextCompacted'
  if (item.status === 'failed') return 'contextCompactionFailed'
  if (item.status === 'interrupted') return 'contextCompactionStopped'
  if (turn?.completed) return 'contextCompacted'
  // 轮次异常结束并不能证明压缩失败；停止显示缺少完成回执的活动状态。
  if (turn?.status === 'failed' || turn?.status === 'interrupted') return 'contextCompaction'
  return item.status === 'inProgress' || item.started_at_ms ? 'compacting' : 'contextCompaction'
}

export function CodingAgentCompaction({ item, turn }: { item: CodingAgentItem; turn?: TurnPresentation }) {
  const { t } = useTranslation()
  return <div className={styles.compaction} role="status" data-history-row={JSON.stringify([item.turn_id, item.id])}>
    <ScanText size={14} aria-hidden="true" /><span>{t(`codingAgent.${compactionLabel(item, turn)}`)}</span>
  </div>
}
