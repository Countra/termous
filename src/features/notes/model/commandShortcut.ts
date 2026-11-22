import { fromMarkdown } from 'mdast-util-from-markdown'

export function commandShortcut(body: string, caret: number, end = caret) {
  if (end !== caret) return
  const start = body.lastIndexOf('\n', caret - 1) + 1
  const query = body.slice(start, caret)
  if (!query.startsWith('/') || !['command', '命令'].some(word => word.startsWith(query.slice(1).toLowerCase()))) return
  if (caret < body.length && body[caret] !== '\n') return
  // 编辑目标必须是独立的顶层段落，围栏、引用、列表、缩进代码和 HTML 块均保留原始输入。
  const block = fromMarkdown(body).children.find(node => node.position?.start.offset === start)
  if (block?.type !== 'paragraph' || block.children.length !== 1 || block.children[0].type !== 'text' ||
      block.children[0].value !== query || block.position?.end.offset !== caret) return
  return {start, end: caret}
}
