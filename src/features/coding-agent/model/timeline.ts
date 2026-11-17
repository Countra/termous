import type { CodingAgentItem } from '#common/coding-agent'

export interface CodingAgentTimelineBlock { key: string; turn: string; user: boolean; items: CodingAgentItem[] }

// 按输入边界分段，保留执行中追加提问的实际位置；只保存原消息引用。
export function codingAgentTimelineBlocks(items: CodingAgentItem[]): CodingAgentTimelineBlock[] {
  const blocks: CodingAgentTimelineBlock[] = []
  for (const item of items) {
    const previous = blocks[blocks.length - 1], user = item.kind === 'userMessage'
    if (!user && previous && !previous.user && previous.turn === item.turn_id) previous.items.push(item)
    else blocks.push({ key: `${item.turn_id}:${item.id}`, turn: item.turn_id, user, items: [item] })
  }
  return blocks
}

export function codingAgentResponseParts(items: CodingAgentItem[]) {
  const hasFinal = items.some(item => item.kind === 'agentMessage' && item.phase === 'final_answer' && item.text.trim())
  const segments: { key: string; process: boolean; items: CodingAgentItem[] }[] = []
  // 仅合并连续过程，不跨越普通正文或计划重排；阶段缺失时维持原生顺序。
  for (const item of items) {
    const process = item.kind !== 'plan' && !(item.kind === 'agentMessage' && item.phase !== 'commentary')
    const previous = segments[segments.length - 1]
    if (process && previous?.process) previous.items.push(item)
    else segments.push({ key: item.id, process, items: [item] })
  }
  return { segments, hasFinal }
}

export function codingAgentDiffLines(diff: string) {
  let inHunk = false
  return diff.split('\n').map(text => {
    if (text.startsWith('@@')) { inHunk = true; return { text, kind: 'hunk' as const } }
    // 块内以多重加减号开头的正文仍是增删行，不能误当成文件头。
    const header = !inHunk && /^(\+\+\+|---)(\s|$)/.test(text)
    return { text, kind: !header && text.startsWith('+') ? 'add' as const : !header && text.startsWith('-') ? 'remove' as const : 'context' as const }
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
