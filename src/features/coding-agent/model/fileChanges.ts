import type { CodingAgentItem } from '#common/coding-agent'
import type { CodingAgentTimelineBlock } from './timeline'

type FileChange = NonNullable<CodingAgentItem['files']>[number]
export interface FileHistory { path: string; edits: FileChange[]; truncated: boolean }

// 同轮追加的用户消息会拆分正文区块。文件汇总按轮次归属，只在最后的答复下出现一次。
export function finalFileChanges(blocks: CodingAgentTimelineBlock[], presentations: ReadonlyMap<string, { answer?: CodingAgentItem }>) {
  const turns = new Map<string, { final?: string; files: Map<string, FileHistory> }>()
  for (const block of blocks) {
    if (block.kind !== 'response') continue
    const turn = turns.get(block.turn) ?? { files: new Map<string, FileHistory>() }
    turns.set(block.turn, turn)
    for (const item of block.items) {
      if (item === presentations.get(block.turn)?.answer) turn.final = block.key
      for (const file of item.files ?? []) {
        const entry = turn.files.get(file.path) ?? { path: file.path, edits: [], truncated: false }
        entry.edits.push(file)
        entry.truncated ||= !!item.truncated
        turn.files.set(file.path, entry)
      }
    }
  }
  const summaries = new Map<string, FileHistory[]>()
  for (const turn of turns.values()) if (turn.final && turn.files.size) summaries.set(turn.final, [...turn.files.values()])
  return summaries
}
