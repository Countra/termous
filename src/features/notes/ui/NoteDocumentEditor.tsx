import {Alert, Button, Dropdown, Input, Modal, Segmented, Select} from 'antd'
import {Bold, Braces, Code, Italic, Link2, List, ListChecks, ListOrdered, Plus, Quote, Route, SquareTerminal, Strikethrough, Table2} from 'lucide-react'
import {useId, useRef, useState} from 'react'
import {useTranslation} from 'react-i18next'
import {setBlockType, toggleMark, wrapIn} from 'prosemirror-commands'
import {wrapInList} from 'prosemirror-schema-list'
import {addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable} from 'prosemirror-tables'
import {TextSelection, type Command} from 'prosemirror-state'
import type {Node} from 'prosemirror-model'
import {parseForwardSpec, serializeForwardBlock, type NoteForwardSpec, type NoteResource} from '#entities/note'
import {editableHref, noteRichSchema as schema} from '../model/rich/schema'
import {noteSlashMatches} from '../model/commandShortcut'
import {NoteBodyEditor, type SourceEditor} from './NoteBodyEditor'
import {NoteForwardForm} from './NoteForwardForm'
import {NoteRichEditor, type RichHandle} from './NoteRichEditor'
import styles from './Notes.module.scss'

type Mode = 'rich' | 'source'
const preference = 'termous.notes.editor'
const commandMarkdown = '```shell\n\n```'
type Form = {value?: NoteForwardSpec; apply: (value: NoteForwardSpec) => void}

export function NoteDocumentEditor({value, resources, disabled, onChange}: {
  value: string; resources: NoteResource[]; disabled: boolean; onChange: (body: string) => void
}) {
  const {t} = useTranslation()
  const label = useId()
  const [mode, setMode] = useState<Mode>(() => localStorage.getItem(preference) === 'source' ? 'source' : 'rich')
  const [mountedRich, setMountedRich] = useState(mode === 'rich')
  const [form, setForm] = useState<Form>()
  const [link, setLink] = useState<string>()
  const [error, setError] = useState(false)
  const [, refreshToolbar] = useState(0)
  const [slashIndex, setSlashIndex] = useState(0)
  const rich = useRef<RichHandle>(undefined)
  const source = useRef<SourceEditor>(undefined)
  const suppressed = useRef('')
  const view = rich.current?.view
  const state = view?.state
  const at = state?.selection.$from
  const query = at?.depth === 1 && at.parent.type === schema.nodes.paragraph && state?.selection.empty &&
    at.parentOffset === at.parent.content.size ? at.parent.textContent : ''
  const matches = mode === 'rich' && query.startsWith('/') && !view?.composing && suppressed.current !== query
    ? noteSlashMatches(query.slice(1)) : []
  const run = (command: Command) => rich.current?.run(command)
  const switchMode = (next: Mode) => {
    if (next === mode || view?.composing) return
    if (next === 'rich') setMountedRich(true)
    localStorage.setItem(preference, next)
    setMode(next)
    setError(false)
    suppressed.current = ''
  }
  function insertRich(node: Node, anchor?: {from: number; to: number; text: string}) {
    run((state, dispatch) => {
      const at = state.selection.$to
      const position = anchor?.from ?? (at.depth ? at.after(1) : at.pos)
      if (anchor && state.doc.nodeAt(position)?.textContent !== anchor.text) return false
      const transaction = anchor ? state.tr.replaceWith(position, anchor.to, node) : state.tr.insert(position, node)
      const next = position + node.nodeSize
      if (node.isAtom && next === transaction.doc.content.size) transaction.insert(next, schema.nodes.paragraph.create())
      if (node.isTextblock) transaction.setSelection(TextSelection.near(transaction.doc.resolve(position + 1)))
      else transaction.setSelection(TextSelection.near(transaction.doc.resolve(next), -1))
      dispatch?.(transaction.scrollIntoView())
      return true
    })
  }
  function insert(kind: 'command' | 'forward', fromSlash = false) {
    if (mode === 'source') {
      if (kind === 'command') source.current?.insert(commandMarkdown)
      else setForm({apply: spec => source.current?.insert(serializeForwardBlock(spec))})
      return
    }
    const anchor = fromSlash && at?.depth === 1 ? {from: at.before(1), to: at.after(1), text: query} : undefined
    if (kind === 'command') insertRich(schema.nodes.code_block.create({lang: 'shell'}), anchor)
    else setForm({apply: spec => insertRich(schema.nodes.forward_block.create({payload: JSON.stringify(spec, null, 2)}), anchor)})
    setSlashIndex(0)
  }

  function editForward(position: number, payload: string) {
    const value = parseForwardSpec(payload)
    if (!value) return
    setForm({value, apply: spec => run((state, dispatch) => {
      const node = state.doc.nodeAt(position)
      if (node?.type !== schema.nodes.forward_block || node.attrs.payload !== payload) return false
      dispatch?.(state.tr.setNodeMarkup(position, undefined, {...node.attrs, payload: JSON.stringify(spec, null, 2)}))
      return true
    })})
  }

  const button = (icon: React.ReactNode, key: string, command: Command) => <Button type="text" size="small" title={t(key)}
    aria-label={t(key)} icon={icon} onMouseDown={event => event.preventDefault()} onClick={() => run(command)} />
  const toggleTask: Command = (state, dispatch) => {
    const at = state.selection.$from
    for (let depth = at.depth; depth > 0; depth--) {
      const item = at.node(depth)
      if (item.type !== schema.nodes.list_item) continue
      dispatch?.(state.tr.setNodeMarkup(at.before(depth), undefined, {...item.attrs, checked: !item.attrs.checked}))
      return true
    }
    const wrap = wrapInList(schema.nodes.bullet_list)
    return wrap(state, transaction => {
      const after = transaction.selection.$from
      for (let depth = after.depth; depth > 0; depth--) {
        if (after.node(depth).type !== schema.nodes.list_item) continue
        transaction.setNodeMarkup(after.before(depth), undefined, {checked: false})
        break
      }
      dispatch?.(transaction)
    })
  }
  const newTable = () => insertRich(schema.nodes.table.create(null, [true, false].map(header =>
    schema.nodes.table_row.create(null, Array.from({length: 2}, () =>
      schema.nodes[header ? 'table_header' : 'table_cell'].createAndFill()!)),
  )))
  const head = at?.parent.type === schema.nodes.heading ? at.parent.attrs.level as number : 0
  const tableCommands: Record<string, Command> = {addRowAfter, addColumnAfter, deleteRow, deleteColumn, deleteTable}
  return <section className={styles['document-editor']} aria-labelledby={label}>
    <div className={styles['document-header']}>
      <span id={label}>{t('notes.body')}</span>
      <Segmented size="small" value={mode} onChange={switchMode} disabled={disabled}
        options={[{value: 'rich', label: t('notes.editor.rich')}, {value: 'source', label: 'Markdown'}]} />
    </div>
    <div className={styles['document-surface']}>
      <div className={styles['document-toolbar']} role="toolbar" aria-label={t('notes.editor.toolbar')}>
        {mode === 'rich' && <>
          <Select size="small" variant="borderless" aria-label={t('notes.editor.paragraph')} value={head}
            options={[{value: 0, label: t('notes.editor.paragraph')}, ...[1, 2, 3, 4, 5, 6].map(level => ({value: level, label: t('notes.editor.heading', {level})}))]}
            onChange={level => run(level ? setBlockType(schema.nodes.heading, {level}) : setBlockType(schema.nodes.paragraph))} />
          {button(<Bold size={16} />, 'notes.editor.bold', toggleMark(schema.marks.strong))}
          {button(<Italic size={16} />, 'notes.editor.italic', toggleMark(schema.marks.em))}
          {button(<Strikethrough size={16} />, 'notes.editor.strike', toggleMark(schema.marks.strike))}
          {button(<Code size={16} />, 'notes.editor.inlineCode', toggleMark(schema.marks.code))}
          <Button type="text" size="small" title={t('notes.editor.link')} aria-label={t('notes.editor.link')} icon={<Link2 size={16} />}
            onMouseDown={event => event.preventDefault()} onClick={() => {
              const mark = rich.current?.view.state.selection.$from.marks().find(item => item.type === schema.marks.link)
              setLink(mark?.attrs.href ?? '')
            }} />
          {button(<List size={16} />, 'notes.editor.list', wrapInList(schema.nodes.bullet_list))}
          {button(<ListOrdered size={16} />, 'notes.editor.ordered', wrapInList(schema.nodes.ordered_list))}
          {button(<ListChecks size={16} />, 'notes.editor.tasks', toggleTask)}
          <Dropdown menu={{items: [
            {key: 'quote', label: t('notes.editor.quote'), icon: <Quote size={15} />},
            {key: 'code', label: t('notes.editor.codeBlock'), icon: <Braces size={15} />},
            {key: 'table', label: t('notes.editor.table'), icon: <Table2 size={15} />},
            ...Object.keys(tableCommands).filter(key => state && tableCommands[key](state)).map(key => ({key, label: t('notes.editor.' + key)})),
          ], onClick: ({key}) => {
            if (key === 'quote') run(wrapIn(schema.nodes.blockquote))
            else if (key === 'code') insertRich(schema.nodes.code_block.create())
            else if (key === 'table') newTable()
            else if (tableCommands[key]) run(tableCommands[key])
          }}} trigger={['click']}><Button type="text" size="small">{t('notes.editor.format')}</Button></Dropdown>
        </>}
        <Dropdown menu={{items: [
          {key: 'command', label: t('notes.commandBlock'), icon: <SquareTerminal size={16} />},
          {key: 'forward', label: t('notes.forward.title'), icon: <Route size={16} />},
        ], onClick: ({key}) => insert(key === 'command' ? 'command' : 'forward')}} trigger={['click']}>
          <Button type="text" size="small" icon={<Plus size={16} />} disabled={disabled}>{t('notes.editor.insert')}</Button>
        </Dropdown>
      </div>
      {mountedRich && <div hidden={mode !== 'rich'} className={styles['rich-container']} onKeyDownCapture={event => {
        if (!matches.length || event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape') {
          event.stopPropagation()
          suppressed.current = query
          refreshToolbar(value => value + 1)
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setSlashIndex(value => (value + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
        } else if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault(); event.stopPropagation()
          insert((matches[slashIndex] ?? matches[0]).id, true)
        }
      }}>
        <NoteRichEditor body={value} editor={rich} label={t('notes.body')} active={mode === 'rich'} disabled={disabled || mode !== 'rich'} onChange={onChange}
          onActivity={() => {
            if (rich.current?.view.state.selection.$from.parent.textContent !== suppressed.current) suppressed.current = ''
            refreshToolbar(value => value + 1)
          }} onError={setError} openSource={() => switchMode('source')} openForward={editForward}
          editLabels={{forward: t('notes.edit'), source: t('notes.editor.editSource')}} />
        {matches.length > 0 && <div className={styles['shortcut-menu']}>
          {matches.map((item, index) => <button type="button" key={item.id} data-active={slashIndex === index}
            onMouseDown={event => event.preventDefault()} onClick={() => insert(item.id, true)}>
            {item.id === 'command' ? <SquareTerminal size={16} /> : <Route size={16} />}
            {t(item.id === 'command' ? 'notes.commandBlock' : 'notes.forward.title')}
          </button>)}
        </div>}
      </div>}
      <div hidden={mode !== 'source'}><NoteBodyEditor value={value} editor={source} disabled={disabled} onChange={onChange}
        onForward={apply => setForm({apply: spec => apply(serializeForwardBlock(spec))})} /></div>
    </div>
    {error && <Alert type="warning" title={t('notes.editor.formatError')} />}
    {form && <NoteForwardForm resources={resources} value={form.value} close={() => setForm(undefined)} save={spec => {
      form.apply(spec); setForm(undefined)
    }} />}
    {link !== undefined && <Modal open title={t('notes.editor.link')} onCancel={() => setLink(undefined)} okText={t('notes.save')}
      okButtonProps={{disabled: !!link && !editableHref(link)}} onOk={() => {
        run((state, dispatch) => {
          const {from, to, empty} = state.selection
          const type = schema.marks.link
          const tr = state.tr
          if (empty) {
            if (link) tr.addStoredMark(type.create({href: link}))
            else tr.removeStoredMark(type)
          } else {
            tr.removeMark(from, to, type)
            if (link) tr.addMark(from, to, type.create({href: link}))
          }
          dispatch?.(tr)
          return true
        })
        setLink(undefined)
      }}><Input value={link} autoFocus onChange={event => setLink(event.target.value)} aria-label={t('notes.editor.link')} /></Modal>}
  </section>
}
