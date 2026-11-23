import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { drawSelection, EditorView, gutters, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { parseNoteMarkdown } from '#entities/note'

export const noteMarkdownExtensions = [
  markdown({base: markdownLanguage, completeHTMLTags: false, pasteURLAsLink: false}),
  syntaxHighlighting(HighlightStyle.define([
    {tag: [tags.heading, tags.strong], color: 'var(--accent)', fontWeight: '650'},
    {tag: tags.emphasis, fontStyle: 'italic'},
    {tag: tags.strikethrough, textDecoration: 'line-through'},
    {tag: [tags.link, tags.url], color: 'var(--accent)', textDecoration: 'underline'},
    {tag: [tags.quote, tags.comment], color: 'var(--text-secondary)'},
    {tag: [tags.processingInstruction, tags.meta], color: 'var(--text-muted)'},
    {tag: tags.monospace, color: 'color-mix(in srgb, var(--success) 72%, var(--text-primary))'},
  ])),
  history(),
  keymap.of([...historyKeymap, ...defaultKeymap]),
  EditorView.lineWrapping,
  drawSelection({drawRangeCursor: false}),
  gutters({fixed: false}),
  lineNumbers(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  EditorView.scrollMargins.of(() => ({top: 100, bottom: 16})),
]

export function sourceBlockInsertion(body: string, at: number, block: string, offset: number) {
  const containing = parseNoteMarkdown(body).children.find(node =>
    (node.position?.start.offset ?? 0) <= at && (node.position?.end.offset ?? -1) >= at)

  function atBoundary(from: number) {
    const before = from > 0 ? '\n\n' : ''
    const after = from < body.length ? '\n\n' : ''
    const insert = before + block + after
    const start = from + before.length
    const result = body.slice(0, from) + insert + body.slice(from)
    // 确认插入点形成独立代码块，避免旧的未闭合围栏吞掉快捷内容。
    const valid = parseNoteMarkdown(result).children.some(node =>
      node.type === 'code' && node.position?.start.offset === start && node.position.end.offset === start + block.length)
    return valid ? {from, insert, caret: start + offset} : undefined
  }

  return atBoundary(containing?.position?.end.offset ?? at) ?? atBoundary(containing?.position?.start.offset ?? 0)
}
