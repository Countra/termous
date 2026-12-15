import type { CodingAgentItem, CodingAgentTurnSummary } from '#common/coding-agent'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'

export interface TurnPresentation {
  status?: string
  completed: boolean
  answer?: CodingAgentItem
  duration?: number
}

export function turnPresentations(items: CodingAgentItem[], summaries: CodingAgentTurnSummary[] = [], latestEvicted = false) {
  const metadata = new Map(summaries.map(turn => [turn.id, turn]))
  const turns = new Map<string, TurnPresentation>()
  for (const item of items) {
    const summary = metadata.get(item.turn_id)
    let turn = turns.get(item.turn_id)
    if (!turn) {
      turn = { status: summary?.status, completed: summary?.status === 'completed', duration: summary?.duration_ms }
      turns.set(item.turn_id, turn)
    }
    if (item.kind !== 'agentMessage' || item.delivery === 'async' || !item.text.trim()) continue
    if (item.phase === 'final_answer') {
      turn.answer = item
      if (!summary) turn.completed = true
    } else if (!item.phase && turn.completed && turn.answer?.phase !== 'final_answer' && !(latestEvicted && items[items.length - 1]?.turn_id === item.turn_id)) {
      // 旧历史没有阶段时，仅在已读到完整轮次末尾后取最后一条助手正文。
      turn.answer = item
    }
  }
  return turns
}

export function latestCompletedPlan(history?: CodingAgentHistoryWindow, currentTurnId?: string) {
  if (!history || history.latestEvicted) return undefined
  const last = history.items[history.items.length - 1]
  if (!last || (currentTurnId && currentTurnId !== last.turn_id)) return undefined
  if (history.turns?.find(turn => turn.id === last.turn_id)?.status !== 'completed') return undefined
  for (let index = history.items.length - 1; index >= 0; index--) {
    const item = history.items[index]
    // 同一轮的补充输入也会使更早的计划失去确认资格。
    if (item.turn_id !== last.turn_id || item.kind === 'userMessage') return undefined
    if (item.kind === 'plan') return item.text.trim() && !item.truncated && (!item.status || item.status === 'completed')
      ? JSON.stringify([item.turn_id, item.id]) : undefined
  }
  return undefined
}

export function latestHistoryPlan(history?: CodingAgentHistoryWindow) {
  if (!history) return undefined
  // 两侧缓存均由远到近存放，摘要始终从最新消息查找，独立于当前可见窗口。
  const parts = [...(history.paging?.newer ?? []), history, ...[...(history.paging?.older ?? [])].reverse()]
  for (const { items } of parts) for (let index = items.length - 1; index >= 0; index--) {
    if (items[index].kind === 'plan' && items[index].text.trim()) return items[index]
  }
}

export function formatWorkDuration(ms: number, locale?: string) {
  const seconds = Math.floor(ms / 1000)
  const parts: [number, string][] = [[Math.floor(seconds / 3600), 'hour'], [Math.floor(seconds / 60) % 60, 'minute'], [seconds % 60, 'second']]
  const visible = seconds === 0 ? parts.slice(-1) : parts.filter(([value]) => value > 0)
  return visible.map(([value, unit]) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value)).join(' ')
}
