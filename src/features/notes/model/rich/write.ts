import {toMarkdown} from 'mdast-util-to-markdown'
import {gfmToMarkdown} from 'mdast-util-gfm'
import type {BlockContent, PhrasingContent, RootContent, Table} from 'mdast'
import type {Mark, Node} from 'prosemirror-model'
import {parseNoteMarkdown} from '#entities/note'
import {blankParagraphMarkdown, type RichProjection} from './project'

export function writeRich(document: Node, projection: RichProjection) {
  if (document.eq(projection.document)) return projection.source
  const chunks: {raw: string; source?: number; opaque?: boolean}[] = []
  document.forEach((node, _offset, childIndex) => {
    const index: number = node.attrs.source
    const original = projection.blocks[index]
    const opaque = node.type.name === 'raw_markdown'
    if (original?.node.eq(node)) chunks.push({raw: original.raw, source: index, opaque})
    else if (opaque) chunks.push({raw: node.attrs.markdown, opaque})
    else if (node.type.name === 'forward_block') chunks.push({raw: '```termous-forward\n' + node.attrs.payload + '\n```'})
    else if (node.type.name === 'paragraph' && node.content.size === 0 && childIndex > 0 && childIndex < document.childCount - 1) {
      // Markdown 会折叠段间空白，通过标准实体保留富文本中间的空段落。
      chunks.push({raw: blankParagraphMarkdown})
    }
    else {
      const raw = toMarkdown({type: 'root', children: [block(node)]}, {extensions: [gfmToMarkdown()]}).replace(/\n$/, '')
      if (raw) chunks.push({raw})
    }
  })
  if (!chunks.length) return ''
  const preserved: {start: number; end: number}[] = []
  let result = chunks[0].source === 0 ? projection.source.slice(0, projection.blocks[0].start) : ''
  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index]
    const previous = chunks[index - 1]?.source
    if (index > 0) {
      result += previous !== undefined && chunk.source === previous + 1
        ? projection.source.slice(projection.blocks[previous].end, projection.blocks[chunk.source].start)
        : '\n\n'
    }
    if (chunk.opaque) preserved.push({start: result.length, end: result.length + chunk.raw.length})
    result += chunk.raw
  }
  const last = chunks[chunks.length - 1]?.source
  result += last !== undefined && last === projection.blocks.length - 1
    ? projection.source.slice(projection.blocks[last].end) : '\n'
  if (preserved.length) {
    const boundaries = new Map(parseNoteMarkdown(result).children.map(node => [node.position?.start.offset, node.position?.end.offset]))
    // 未闭合围栏和 HTML 可能吞入后面的新段落，阻止这种编辑改变保留块的范围。
    if (preserved.some(range => boundaries.get(range.start) !== range.end)) {
      throw new RangeError('保留的 Markdown 块边界已变化')
    }
  }
  return result
}

function block(node: Node): RootContent {
  switch (node.type.name) {
    case 'paragraph': return {type: 'paragraph', children: inlines(node)}
    case 'heading': return {type: 'heading', depth: node.attrs.level, children: inlines(node)}
    case 'horizontal_rule': return {type: 'thematicBreak'}
    case 'blockquote': return {type: 'blockquote', children: nodeChildren(node).map(block) as BlockContent[]}
    case 'code_block': return {type: 'code', lang: node.attrs.lang || undefined, meta: node.attrs.meta || undefined, value: node.textContent}
    case 'ordered_list':
    case 'bullet_list': return {
      type: 'list', ordered: node.type.name === 'ordered_list', start: node.attrs.order, spread: node.attrs.spread,
      children: nodeChildren(node).map(item => ({type: 'listItem', checked: item.attrs.checked, spread: item.attrs.spread,
        children: nodeChildren(item).map(block) as BlockContent[]})),
    }
    case 'table': return table(node)
    default: throw new RangeError('当前块无法保存为 Markdown')
  }
}

function table(node: Node): Table {
  const rows = nodeChildren(node)
  return {
    type: 'table', align: nodeChildren(rows[0]).map(cell => cell.attrs.align),
    children: rows.map(row => ({type: 'tableRow', children: nodeChildren(row).map(cell => {
      if (cell.attrs.colspan !== 1 || cell.attrs.rowspan !== 1) {
        throw new RangeError('Markdown 表格不支持合并单元格')
      }
      return {type: 'tableCell', children: inlines(cell.firstChild!)}
    })})),
  }
}

function nodeChildren(node: Node) {
  const children: Node[] = []
  node.forEach(child => children.push(child))
  return children
}

function inlines(parent: Node): PhrasingContent[] {
  type Span = { children: PhrasingContent[]; mark?: Mark }
  const root: Span = {children: []}
  const stack: Span[] = [root]
  parent.forEach(node => {
    const code = node.marks.some(mark => mark.type.name === 'code')
    const marks = code ? node.marks.filter(mark => mark.type.name !== 'code') : node.marks
    let depth = 0
    while (depth < marks.length && stack[depth + 1]?.mark?.eq(marks[depth])) depth++
    stack.length = depth + 1
    for (const mark of marks.slice(depth)) {
      const children: PhrasingContent[] = []
      const span: PhrasingContent = mark.type.name === 'link'
        ? {type: 'link', url: mark.attrs.href, title: mark.attrs.title, children}
        : {type: mark.type.name === 'em' ? 'emphasis' : mark.type.name === 'strike' ? 'delete' : 'strong', children}
      stack[stack.length - 1].children.push(span)
      stack.push({children, mark})
    }
    const children = stack[stack.length - 1].children
    if (node.type.name === 'hard_break') children.push({type: 'break'})
    else if (code) children.push({type: 'inlineCode', value: node.text ?? ''})
    else children.push({type: 'text', value: node.text ?? ''})
  })
  return root.children
}
