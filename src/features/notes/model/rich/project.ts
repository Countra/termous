import type {BlockContent, PhrasingContent, RootContent} from 'mdast'
import type {Mark, Node} from 'prosemirror-model'
import {forwardBlock, noteForwardLanguage, parseNoteMarkdown} from '#entities/note'
import {editableHref, noteRichSchema as schema} from './schema'

export const blankParagraphMarkdown = '&nbsp;'

type SourceFragment = {node: Node; raw: string; start: number; end: number}
export interface RichProjection {
  document: Node
  source: string
  blocks: SourceFragment[]
}

function inline(nodes: PhrasingContent[], marks: readonly Mark[] = []): Node[] {
  return nodes.flatMap(node => {
    switch (node.type) {
      case 'text': return node.value ? [schema.text(node.value, marks)] : []
      case 'break': return [schema.nodes.hard_break.create(null, null, marks)]
      case 'inlineCode': return node.value ? [schema.text(node.value, [...marks, schema.marks.code.create()])] : []
      case 'strong': return inline(node.children, [...marks, schema.marks.strong.create()])
      case 'emphasis': return inline(node.children, [...marks, schema.marks.em.create()])
      case 'delete': return inline(node.children, [...marks, schema.marks.strike.create()])
      case 'link':
        if (!editableHref(node.url)) throw new RangeError('链接格式需在 Markdown 中编辑')
        return inline(node.children, [...marks, schema.marks.link.create({href: node.url, title: node.title})])
      default: throw new RangeError('此段包含 Markdown 原文')
    }
  })
}

export function projectRich(body: string): RichProjection {
  const blocks = parseNoteMarkdown(body).children.map((block, source) => {
    const start = block.position?.start.offset ?? 0
    const end = block.position?.end.offset ?? start
    const raw = body.slice(start, end)
    let node: Node
    try {
      node = block.type === 'paragraph' && raw === blankParagraphMarkdown
        ? schema.nodes.paragraph.create({source})
        : projectBlock(block, body, source)
    } catch (reason) {
      if (!(reason instanceof RangeError)) throw reason
      node = schema.nodes.raw_markdown.create({source, markdown: raw})
    }
    return {node, raw, start, end}
  })
  return {document: schema.nodes.doc.create(null, blocks.length ? blocks.map(block => block.node) : schema.nodes.paragraph.create()), source: body, blocks}
}

function projectBlock(node: RootContent, body: string, source = -1): Node {
  const children = (content: Array<BlockContent | RootContent>) => content.map(child => projectBlock(child, body))
  switch (node.type) {
    case 'paragraph': return schema.nodes.paragraph.create({source}, inline(node.children))
    case 'heading': return schema.nodes.heading.create({source, level: node.depth}, inline(node.children))
    case 'thematicBreak': return schema.nodes.horizontal_rule.create({source})
    case 'blockquote': return schema.nodes.blockquote.createChecked({source}, children(node.children))
    case 'list':
      return schema.nodes[node.ordered ? 'ordered_list' : 'bullet_list'].createChecked(
        {source, order: node.start ?? 1, spread: Boolean(node.spread)}, node.children.map(item =>
          schema.nodes.list_item.createChecked({checked: item.checked ?? null, spread: Boolean(item.spread)}, children(item.children))),
      )
    case 'code': {
      if (node.lang === noteForwardLanguage) {
        const forward = source >= 0 ? forwardBlock(body, node) : undefined
        if (!forward) throw new RangeError('转发代码块需在 Markdown 中编辑')
        return schema.nodes.forward_block.create({source, payload: forward.payload})
      }
      const raw = body.slice(node.position?.start.offset, node.position?.end.offset)
      const opening = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1]
      const closing = /\n {0,3}(`{3,}|~{3,})[ \t]*$/.exec(raw)?.[1]
      if (opening && (!closing || closing[0] !== opening[0] || closing.length < opening.length)) {
        throw new RangeError('代码块需在 Markdown 中闭合')
      }
      return schema.nodes.code_block.create({source, lang: node.lang ?? '', meta: node.meta ?? ''}, node.value ? schema.text(node.value) : null)
    }
    case 'table':
      return schema.nodes.table.createChecked({source}, node.children.map((row, rowIndex) =>
        schema.nodes.table_row.createChecked(null, row.children.map((cell, col) =>
          schema.nodes[rowIndex === 0 ? 'table_header' : 'table_cell'].create({align: node.align?.[col] ?? null},
            schema.nodes.paragraph.create(null, inline(cell.children))),
        )),
      ))
    default: throw new RangeError('此段需在 Markdown 中编辑')
  }
}
