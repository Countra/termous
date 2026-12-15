import type { CodingAgentItem } from '#common/coding-agent'

export interface CodingAgentTimelineBlock { key: string; turn: string; kind: 'user' | 'response'; items: CodingAgentItem[] }

// 同一轮内的追加输入分隔回复区块，工作步骤保留在所属回复中。
export function codingAgentTimelineBlocks(items: CodingAgentItem[]): CodingAgentTimelineBlock[] {
  const blocks: CodingAgentTimelineBlock[] = []
  for (const item of items) {
    const previous = blocks[blocks.length - 1]
    const kind = item.kind === 'userMessage' ? 'user' : 'response'
    if (kind === 'response' && previous?.kind === 'response' && previous.turn === item.turn_id) previous.items.push(item)
    else blocks.push({ key: `${item.turn_id}:${item.id}`, turn: item.turn_id, kind, items: [item] })
  }
  return blocks
}

export function codingAgentResponseParts(items: CodingAgentItem[], showReasoningSummaries: boolean) {
  const segments: { key: string; kind: 'message' | 'process' | 'image' | 'compaction' | 'question' | 'subagent'; items: CodingAgentItem[] }[] = []
  // 仅合并连续过程，不跨越普通正文或计划重排；阶段缺失时维持原生顺序。
  for (const item of items) {
    if (item.kind === 'reasoning' && (!showReasoningSummaries || !item.text.trim())) continue
    // 正文启动事件可能先于首段文字，空项不应提前切断工具组。
    if ((item.kind === 'agentMessage' || item.kind === 'plan') && !item.text.trim() && !item.images?.length && !item.attachments?.length && !item.async_questions?.length && !item.truncated) continue
    const kind = item.kind === 'contextCompaction' ? 'compaction'
      : item.subagent_activity?.length ? 'subagent'
      : item.kind === 'userQuestion' ? 'question'
      : item.kind === 'imageView' ? 'image'
      : ['plan', 'agentMessage', 'reasoning'].includes(item.kind) ? 'message' : 'process'
    const previous = segments[segments.length - 1]
    const activityState = item.subagent_activity?.[0]?.state
    const sameActivity = kind === 'subagent' && previous?.kind === 'subagent' && !!activityState &&
      item.subagent_activity?.every(agent => agent.state === activityState) &&
      previous.items.every(value => value.subagent_activity?.every(agent => agent.state === activityState))
    if (((kind === 'process' || kind === 'image') && previous?.kind === kind) || sameActivity) previous.items.push(item)
    else segments.push({ key: item.id, kind, items: [item] })
  }
  return segments
}

export function isCodingAgentTurnBetweenOutputs(items: CodingAgentItem[], turnId: string) {
  let latestOutput: CodingAgentItem | undefined
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]
    if (item.turn_id !== turnId || item.kind === 'reasoning' || item.kind === 'planProgress') continue
    const textOutput = item.kind === 'agentMessage' || item.kind === 'plan'
    if (item.kind !== 'userMessage' && !textOutput && item.status === 'inProgress') return false
    latestOutput ??= item
  }
  if (latestOutput?.kind !== 'agentMessage' && latestOutput?.kind !== 'plan') return true
  if (!latestOutput.text.trim()) return true
  // 没有完成回执时继续显示已有正文，避免将流式输出误当成停顿。
  return (latestOutput.delivery === 'async' || latestOutput.phase !== 'final_answer') && (!!latestOutput.completed_at_ms || latestOutput.status === 'completed')
}

export function codingAgentDiffLines(diff: string) {
  let inHunk = false, oldLine: number | undefined, newLine: number | undefined
  return diff.split('\n').map(text => {
    if (text.startsWith('@@')) {
      inHunk = true
      const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
      oldLine = range ? Number(range[1]) : undefined
      newLine = range ? Number(range[2]) : undefined
      return { text, kind: 'hunk' as const }
    }
    // 块内以多重加减号开头的正文仍是增删行，不能误当成文件头。
    const header = !inHunk && /^(\+\+\+|---)(\s|$)/.test(text)
    const kind = !header && text.startsWith('+') ? 'add' : !header && text.startsWith('-') ? 'remove' : 'context'
    const numbered = kind !== 'context' || text.startsWith(' ')
    const number = numbered ? kind === 'remove' ? oldLine : newLine : undefined
    if (numbered && oldLine !== undefined && kind !== 'add') oldLine++
    if (numbered && newLine !== undefined && kind !== 'remove') newLine++
    return { text, kind, number } as const
  })
}

export function codingAgentDiffCounts(diff: string) {
  let added = 0, removed = 0
  for (const line of codingAgentDiffLines(diff)) {
    if (line.kind === 'add') added++
    if (line.kind === 'remove') removed++
  }
  return { added, removed }
}

export function codingAgentViewPrefix(source: string, session: string) {
  return JSON.stringify([source, session]) + ':'
}
