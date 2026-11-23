import {Schema, type MarkSpec, type NodeSpec} from 'prosemirror-model'
import {tableNodes} from 'prosemirror-tables'
import {parseForwardSpec} from '#entities/note'

const source = {source: {default: -1}}
const nodes: Record<string, NodeSpec> = {
  doc: {content: 'block+'},
  text: {group: 'inline'},
  paragraph: {attrs: source, group: 'block', content: 'inline*', parseDOM: [{tag: 'p'}], toDOM: () => ['p', 0]},
  heading: {
    attrs: {...source, level: {default: 1}}, group: 'block', content: 'inline*', defining: true,
    parseDOM: [1, 2, 3, 4, 5, 6].map(level => ({tag: 'h' + level, attrs: {level}})),
    toDOM: node => ['h' + node.attrs.level, 0],
  },
  blockquote: {attrs: source, group: 'block', content: 'block+', defining: true, parseDOM: [{tag: 'blockquote'}], toDOM: () => ['blockquote', 0]},
  horizontal_rule: {attrs: source, group: 'block', parseDOM: [{tag: 'hr'}], toDOM: () => ['hr']},
  hard_break: {inline: true, group: 'inline', selectable: false, parseDOM: [{tag: 'br'}], toDOM: () => ['br']},
  bullet_list: {
    attrs: {...source, spread: {default: false}}, group: 'block', content: 'list_item+',
    parseDOM: [{tag: 'ul'}], toDOM: () => ['ul', 0],
  },
  ordered_list: {
    attrs: {...source, spread: {default: false}, order: {default: 1}}, group: 'block', content: 'list_item+',
    parseDOM: [{tag: 'ol', getAttrs: node => ({order: Number(node.getAttribute('start')) || 1})}],
    toDOM: node => ['ol', {start: node.attrs.order}, 0],
  },
  list_item: {
    attrs: {checked: {default: null}, spread: {default: false}}, content: 'paragraph block*', defining: true,
    parseDOM: [{tag: 'li', getAttrs: element => {
      const checked = element.getAttribute('data-checked')
      return {checked: checked === 'true' ? true : checked === 'false' ? false : null}
    }}],
    toDOM: node => ['li', node.attrs.checked == null ? {} : {'data-checked': String(node.attrs.checked)}, 0],
  },
  code_block: {
    attrs: {...source, lang: {default: ''}, meta: {default: ''}}, group: 'block', content: 'text*', marks: '',
    code: true, defining: true,
    parseDOM: [{tag: 'pre', preserveWhitespace: 'full', getAttrs: element => ({
      lang: element.getAttribute('data-note-language') ?? '',
      meta: element.getAttribute('data-note-meta') ?? '',
    })}],
    toDOM: node => ['pre', {'data-note-language': node.attrs.lang, 'data-note-meta': node.attrs.meta}, ['code', 0]],
  },
  forward_block: {
    attrs: {...source, payload: {default: ''}}, group: 'block', atom: true, isolating: true,
    parseDOM: [{tag: 'div[data-note-block="forward"]', getAttrs: element => {
      const payload = element.textContent ?? ''
      return parseForwardSpec(payload) ? {payload} : false
    }}],
    toDOM: node => ['div', {'data-note-block': 'forward'}, node.attrs.payload],
  },
  raw_markdown: {
    attrs: {...source, markdown: {default: ''}}, group: 'block', atom: true, isolating: true,
    parseDOM: [{tag: 'pre[data-note-block="raw"]', priority: 60,
      getAttrs: element => element.textContent ? {markdown: element.textContent} : false}],
    toDOM: node => ['pre', {'data-note-block': 'raw'}, node.attrs.markdown],
  },
  ...tableNodes({
    tableGroup: 'block', cellContent: 'paragraph',
    cellAttributes: {
      align: {
        default: null,
        getFromDOM: element => ['left', 'center', 'right'].includes(element.style.textAlign) ? element.style.textAlign : null,
        setDOMAttr: (value, attrs) => { if (typeof value === 'string' && ['left', 'center', 'right'].includes(value)) attrs.style = 'text-align:' + value },
      },
    },
  }),
}
nodes.table = {...nodes.table, attrs: source}

export function editableHref(value: string) {
  return (/^https?:\/\/[^ \t\r\n\\]+$/i.test(value) || /^(?:#|\/(?!\/)|\.{1,2}\/)[^ \t\r\n\\]*$/.test(value))
}

const marks: Record<string, MarkSpec> = {
  strong: {parseDOM: [{tag: 'strong'}, {tag: 'b'}], toDOM: () => ['strong', 0]},
  em: {parseDOM: [{tag: 'em'}, {tag: 'i'}], toDOM: () => ['em', 0]},
  strike: {parseDOM: [{tag: 's'}, {tag: 'del'}], toDOM: () => ['s', 0]},
  code: {code: true, parseDOM: [{tag: 'code'}], toDOM: () => ['code', 0]},
  link: {
    attrs: {href: {}, title: {default: null}}, inclusive: false,
    parseDOM: [{tag: 'a[href]', getAttrs: node => {
      const href = node.getAttribute('href') ?? ''
      return editableHref(href) ? {href, title: node.getAttribute('title')} : false
    }}],
    // 编辑区域内的链接用于选中和编辑，点击打开由笔记阅读器负责。
    toDOM: mark => ['a', {href: mark.attrs.href, title: mark.attrs.title, 'data-note-link': ''}, 0],
  },
}

export const noteRichSchema = new Schema({nodes, marks})
