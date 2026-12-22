import {Alert, Button, Input, Modal} from 'antd'
import {Bold, Braces, ChevronDown, Code, CodeXml, Ellipsis, Italic, Link2, List, ListChecks, ListOrdered, Plus, Quote, Route, SquareTerminal, Strikethrough, Table2, Type} from 'lucide-react'
import {useId, useImperativeHandle, useLayoutEffect, useRef, useState} from 'react'
import {useTranslation} from 'react-i18next'
import {setBlockType, toggleMark, wrapIn} from 'prosemirror-commands'
import {wrapInList} from 'prosemirror-schema-list'
import {addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable} from 'prosemirror-tables'
import {TextSelection, type Command} from 'prosemirror-state'
import type {MarkType, Node} from 'prosemirror-model'
import {parseForwardSpec, serializeForwardBlock, type NoteForwardSpec, type NoteResource} from '#entities/note'
import {ActionDropdown, SelectControl} from '#shared/ui'
import {editableHref, noteRichSchema as schema} from '../model/rich/schema'
import {noteSlashMatches} from '../model/commandShortcut'
import type {NoteSaveInput} from '../model/useNoteSave'
import {NoteBodyEditor, noteCommandCaret, noteCommandFence, type SourceEditor} from './NoteBodyEditor'
import {NoteForwardForm} from './NoteForwardForm'
import {NoteRichEditor, type RichHandle} from './NoteRichEditor'
import {NoteShortcutMenu} from './NoteShortcutMenu'
import styles from './Notes.module.scss'

type Mode = 'rich' | 'source'
const preference = 'termous.notes.editor'
type Form = {value?: NoteForwardSpec; apply: (value: NoteForwardSpec) => void}

export function NoteDocumentEditor({value, resources, defaultSshId, disabled, onChange, variant, checkSave}: {
  value: string; resources: NoteResource[]; disabled: boolean; onChange: (body: string) => void
  variant?: 'workbench'
  defaultSshId?: string
  checkSave?: NoteSaveInput['checkBody']
}) {
  const {t} = useTranslation()
  const modeGroup = useId()
  const [mode, setMode] = useState<Mode>(() => {
    try {
      return localStorage.getItem(preference) === 'source' ? 'source' : 'rich'
    } catch {
      return 'rich'
    }
  })
  const [mountedRich, setMountedRich] = useState(mode === 'rich')
  const [form, setForm] = useState<Form>()
  const [link, setLink] = useState<string>()
  const [error, setError] = useState(false)
  const formatError = useRef(false)
  const [, refreshToolbar] = useState(0)
  const [slashIndex, setSlashIndex] = useState(0)
  const rich = useRef<RichHandle>(undefined)
  const source = useRef<SourceEditor>(undefined)
  const writingSurface = useRef<HTMLDivElement>(null)
  const modePositions = useRef<Partial<Record<Mode, number>>>({})
  const nextScrollTop = useRef<number>(undefined)
  const suppressed = useRef('')
  useImperativeHandle(checkSave, () => () => {
    const composing = mode === 'rich' ? rich.current?.view.composing : source.current?.composing()
    if (composing) return 'composing'
    if (mode === 'rich' && formatError.current) return 'format'
  }, [mode])
  const view = rich.current?.view
  const state = view?.state
  const at = state?.selection.$from
  const query = at?.depth === 1 && at.parent.type === schema.nodes.paragraph && state?.selection.empty &&
    at.parentOffset === at.parent.content.size ? at.parent.textContent : ''
  const matches = mode === 'rich' && !disabled && query.startsWith('/') && !view?.composing && suppressed.current !== query
    ? noteSlashMatches(query.slice(1)) : []
  const run = (command: Command) => rich.current?.run(command)
  const reportFormatError = (failed: boolean) => {
    formatError.current = failed
    setError(failed)
  }
  const switchMode = (next: Mode) => {
    if (disabled || next === mode || rich.current?.view.composing || source.current?.composing()) return
    const scroll = writingSurface.current?.closest<HTMLElement>('[data-note-document-scroll]')
    if (scroll) {
      modePositions.current[mode] = scroll.scrollTop
      nextScrollTop.current = modePositions.current[next] ?? scroll.scrollTop
    }
    if (next === 'rich') setMountedRich(true)
    setMode(next)
    reportFormatError(false)
    suppressed.current = ''
    try {
      localStorage.setItem(preference, next)
    } catch {
      // 本机偏好不可写时，编辑模式仍在当前会话生效。
    }
  }
  useLayoutEffect(() => {
    const scroll = writingSurface.current?.closest<HTMLElement>('[data-note-document-scroll]')
    if (scroll && nextScrollTop.current !== undefined) scroll.scrollTop = nextScrollTop.current
    nextScrollTop.current = undefined
  }, [mode])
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
      if (kind === 'command') source.current?.insert(noteCommandFence, noteCommandCaret)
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

  const button = (icon: React.ReactNode, key: string, command: Command, pressed?: boolean) => <Button type="text" size="small"
    disabled={disabled} title={t(key)} aria-label={t(key)} aria-pressed={pressed} icon={icon}
    onMouseDown={event => event.preventDefault()} onClick={() => run(command)} />
  const markActive = (mark: MarkType) => {
    if (!state) return false
    const {empty, $from, from, to} = state.selection
    return empty ? Boolean(mark.isInSet(state.storedMarks ?? $from.marks())) : state.doc.rangeHasMark(from, to, mark)
  }
  const markButton = (icon: React.ReactNode, key: string, mark: MarkType) => button(icon, key, toggleMark(mark), markActive(mark))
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
  const insertMenu = <ActionDropdown disabled={disabled} menu={{items: [
    {key: 'command', label: t('notes.commandBlock'), icon: <SquareTerminal size={16} />},
    {key: 'forward', label: t('notes.forward.title'), icon: <Route size={16} />},
  ], onClick: ({key}) => insert(key === 'command' ? 'command' : 'forward')}}>
    <Button type="text" size="small" className={styles['insert-trigger']} data-tour="note-editor-insert" aria-haspopup="menu" aria-label={t('notes.editor.insert')}
      icon={<Plus size={16} />} disabled={disabled}>
      <span className={styles['insert-label']}>{t('notes.editor.insert')}</span><ChevronDown size={12} aria-hidden="true" />
    </Button>
  </ActionDropdown>
  return <section className={styles['document-editor']} data-variant={variant} aria-label={t('notes.editor.body')}>
    <div className={styles['document-toolbar']} data-tour="note-editor-toolbar" data-mode={mode} role="group" aria-label={t('notes.editor.toolbar')}>
        {mode === 'rich' && <div className={styles['format-tools']}>
          <SelectControl<number> size="small" className={styles['paragraph-select']} popupMatchSelectWidth={160}
            disabled={disabled} aria-label={t('notes.editor.paragraph')} value={head}
            options={[{value: 0, label: t('notes.editor.paragraph')}, ...[1, 2, 3, 4, 5, 6].map(level => ({value: level, label: t('notes.editor.heading', {level})}))]}
            onChange={level => run(level ? setBlockType(schema.nodes.heading, {level}) : setBlockType(schema.nodes.paragraph))} />
          <div className={styles['format-group']}>
            {markButton(<Bold size={16} />, 'notes.editor.bold', schema.marks.strong)}
            {markButton(<Italic size={16} />, 'notes.editor.italic', schema.marks.em)}
            {markButton(<Strikethrough size={16} />, 'notes.editor.strike', schema.marks.strike)}
            {markButton(<Code size={16} />, 'notes.editor.inlineCode', schema.marks.code)}
            <Button type="text" size="small" disabled={disabled} title={t('notes.editor.link')} aria-label={t('notes.editor.link')}
              icon={<Link2 size={16} />} onMouseDown={event => event.preventDefault()} onClick={() => {
                const mark = rich.current?.view.state.selection.$from.marks().find(item => item.type === schema.marks.link)
                setLink(mark?.attrs.href ?? '')
              }} />
          </div>
          <div className={styles['format-group']}>
            {button(<List size={16} />, 'notes.editor.list', wrapInList(schema.nodes.bullet_list))}
            {button(<ListOrdered size={16} />, 'notes.editor.ordered', wrapInList(schema.nodes.ordered_list))}
            {button(<ListChecks size={16} />, 'notes.editor.tasks', toggleTask)}
          </div>
          <ActionDropdown disabled={disabled} menu={{items: [
            {key: 'quote', label: t('notes.editor.quote'), icon: <Quote size={15} />},
            {key: 'code', label: t('notes.editor.codeBlock'), icon: <Braces size={15} />},
            {key: 'table', label: t('notes.editor.table'), icon: <Table2 size={15} />},
            ...Object.keys(tableCommands).filter(key => state && tableCommands[key](state)).map(key => ({key, label: t(`notes.editor.${key}`)})),
          ], onClick: ({key}) => {
            if (key === 'quote') run(wrapIn(schema.nodes.blockquote))
            else if (key === 'code') insertRich(schema.nodes.code_block.create())
            else if (key === 'table') newTable()
            else if (tableCommands[key]) run(tableCommands[key])
          }}}>
            <Button type="text" size="small" aria-haspopup="menu" disabled={disabled}
              aria-label={t('notes.editor.format')} title={variant ? t('notes.editor.format') : undefined}
              icon={variant ? <Ellipsis size={16} /> : undefined}>
              {variant ? undefined : <>{t('notes.editor.format')}<ChevronDown size={12} aria-hidden="true" /></>}
            </Button>
          </ActionDropdown>
        </div>}
      <div className={styles['document-actions']}>
        {insertMenu}
        <div className={styles['mode-tabs']} role="radiogroup" aria-label={t('notes.editor.mode')}>
          <label className={styles['mode-tab']}>
            <input type="radio" name={modeGroup} checked={mode === 'rich'} disabled={disabled} onChange={() => switchMode('rich')} />
            <Type size={14} aria-hidden="true" />
            <span>{t('notes.editor.rich')}</span>
          </label>
          <label className={styles['mode-tab']}>
            <input type="radio" name={modeGroup} checked={mode === 'source'} disabled={disabled} onChange={() => switchMode('source')} />
            <CodeXml size={15} aria-hidden="true" />
            <span>Markdown</span>
          </label>
        </div>
      </div>
    </div>
    <div className={styles['writing-surface']} ref={writingSurface}>
      {mountedRich && <div hidden={mode !== 'rich'} className={styles['writing-mode']} onKeyDownCapture={event => {
        if (!matches.length || rich.current?.view.composing || event.nativeEvent.isComposing || event.keyCode === 229) return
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
        <NoteRichEditor body={value} editor={rich} label={t('notes.editor.body')} active={mode === 'rich'} disabled={disabled || mode !== 'rich'} onChange={onChange}
          onActivity={() => {
            if (rich.current?.view.state.selection.$from.parent.textContent !== suppressed.current) suppressed.current = ''
            refreshToolbar(value => value + 1)
          }} onError={reportFormatError} openSource={() => switchMode('source')} openForward={editForward}
          editLabels={{forward: t('notes.edit'), source: t('notes.editor.editSource'), forwardModes: {
            local: {title: t('notes.forward.local'), listen: t('notes.forward.deviceListener'), target: t('notes.forward.sshTarget')},
            remote: {title: t('notes.forward.remote'), listen: t('notes.forward.sshListener'), target: t('notes.forward.deviceTarget')},
            dynamic: {title: t('notes.forward.dynamic'), listen: t('notes.forward.socksListener')},
          }}} />
        {matches.length > 0 && <NoteShortcutMenu items={matches} selected={matches[slashIndex] ? slashIndex : 0}
          choose={kind => insert(kind, true)} />}
      </div>}
      <div hidden={mode !== 'source'} className={styles['writing-mode']}><NoteBodyEditor value={value} active={mode === 'source'}
        editor={source} disabled={disabled} onChange={onChange} variant={variant}
        onForward={apply => setForm({apply: spec => apply(serializeForwardBlock(spec))})} /></div>
    </div>
    {mode === 'rich' && error && <Alert type="warning" title={t('notes.editor.formatError')} />}
    {form && <NoteForwardForm resources={resources} defaultSshId={defaultSshId} value={form.value} close={() => setForm(undefined)} save={spec => {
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
