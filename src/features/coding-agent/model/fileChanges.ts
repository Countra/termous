import type { CodingAgentItem } from '#common/coding-agent'
import type { CodingAgentTimelineBlock } from './timeline'

type FileChange = NonNullable<CodingAgentItem['files']>[number]
export interface FileEdit extends FileChange { itemId: string; turnId: string; index: number; truncated: boolean }
export interface FileHistory { path: string; edits: FileEdit[]; truncated: boolean }

export function fileDiffTruncated(file: FileChange, item: CodingAgentItem) {
  return file.diff_truncated ?? !!item.truncated
}

// 同轮追加的用户消息会拆分正文区块。文件汇总按轮次归属，只在最后的答复下出现一次。
export function finalFileChanges(blocks: CodingAgentTimelineBlock[], presentations: ReadonlyMap<string, { answer?: CodingAgentItem }>) {
  const turns = new Map<string, { final?: string; files: Map<string, FileHistory>; filesOmitted: boolean }>()
  for (const block of blocks) {
    if (block.kind !== 'response') continue
    const turn = turns.get(block.turn) ?? { files: new Map<string, FileHistory>(), filesOmitted: false }
    turns.set(block.turn, turn)
    for (const item of block.items) {
      if (item === presentations.get(block.turn)?.answer) turn.final = block.key
      turn.filesOmitted ||= !!item.files_omitted
      for (const [index, file] of (item.files ?? []).entries()) {
        const entry = turn.files.get(file.path) ?? { path: file.path, edits: [], truncated: false }
        const truncated = fileDiffTruncated(file, item)
        entry.edits.push({ ...file, itemId: item.id, turnId: item.turn_id, index, truncated })
        entry.truncated ||= truncated
        turn.files.set(file.path, entry)
      }
    }
  }
  const summaries = new Map<string, { files: FileHistory[]; filesOmitted: boolean }>()
  for (const turn of turns.values()) if (turn.final && turn.files.size) {
    summaries.set(turn.final, { files: [...turn.files.values()], filesOmitted: turn.filesOmitted })
  }
  return summaries
}
