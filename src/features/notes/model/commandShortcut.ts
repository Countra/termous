import {parseNoteMarkdown} from '#entities/note'

const noteSlashCommands = [
  {id: 'command', words: ['command', '命令']},
  {id: 'forward', words: ['forward', '转发']},
] as const

export function noteSlashMatches(query: string) {
  return noteSlashCommands.filter(item => item.words.some(word => word.startsWith(query.toLowerCase())))
}

export function noteSlashShortcut(body: string, caret: number, end = caret) {
  if (end !== caret) return
  const start = body.lastIndexOf('\n', caret - 1) + 1
  const query = body.slice(start, caret)
  if (!query.startsWith('/')) return
  const matches = noteSlashMatches(query.slice(1))
  if (!matches.length) return
  if (caret < body.length && body[caret] !== '\n') return
  // 编辑目标必须是独立的顶层段落，围栏、引用、列表、缩进代码和 HTML 块均保留原始输入。
  const block = parseNoteMarkdown(body).children.find(node => node.position?.start.offset === start)
  if (block?.type !== 'paragraph' || block.children.length !== 1 || block.children[0].type !== 'text' ||
      block.children[0].value !== query || block.position?.end.offset !== caret) return
  return {start, end: caret, matches}
}
