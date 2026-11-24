import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { App, Button, Tooltip } from 'antd'
import { Copy, SquareTerminal, Terminal } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { writeClipboardText } from '#shared/clipboard'
import { isTerminalDraftSafe } from '../model/noteActions'
import { NoteCommandDraft, type NoteCommandReview, type NoteCommandTarget } from './NoteCommandDraft'
import {forwardBlock, parseNoteMarkdown, type NoteForwardBlock} from '../model/forwardBlocks'
import {NoteForwardContext} from '../model/forwardRuntime'
import {NoteForwardCard} from './NoteForwardCard'
import {NoteForwardPendingActions} from './NoteForwardMonitor'
import {noteSearchAnchors, searchBlockAttributes} from './noteSearchAnchors'
import styles from './NoteMarkdown.module.scss'

const commandLanguage = /^language-(shell|sh|bash|zsh|fish|powershell|pwsh|cmd|bat|batch)$/i
const markdownPlugins = [remarkGfm]
const searchPlugins = [noteSearchAnchors]
const noteRendering = createContext<{
  forwards: Map<number, NoteForwardBlock>; noteId?: string; revision?: string | number
  target?: NoteCommandTarget; busy: boolean; choose: (text: string) => void; onOpenLink?: (url: string) => void
  searchPositions?: boolean
} | undefined>(undefined)

const markdownComponents: Components = {
  pre: function NotePre({node, children}) {
    const {t} = useTranslation()
    const {message} = App.useApp()
    const forwarding = useContext(NoteForwardContext)
    const rendering = useContext(noteRendering)
    const position = rendering?.searchPositions ? searchBlockAttributes(node) : undefined
    const offset = node?.position?.start.offset
    const block = offset === undefined ? undefined : rendering?.forwards.get(offset)
    if (block && forwarding && rendering?.noteId && typeof rendering.revision === 'number') {
      const {noteId, revision} = rendering
      const card = <NoteForwardCard key={JSON.stringify([noteId, revision, block.payload])}
        block={block} note={{id: noteId, revision}} binding={forwarding} searchPositions={rendering.searchPositions} />
      return position ? <div {...position}>{card}</div> : card
    }
    const code = node?.children[0]
    const classes = code?.type === 'element' && code.tagName === 'code' && code.properties.className
    const language = Array.isArray(classes) && classes.find(item => typeof item === 'string' && commandLanguage.test(item))
    const value = code?.type === 'element' && code.children[0]
    if (typeof language !== 'string' || (value && value.type !== 'text')) return <pre {...position}>{children}</pre>
    // mdast 转为 HTML 时额外追加一个换行，其余空白属于用户正文。
    const text = (value ? value.value : '').replace(/\r\n/g, '\n').replace(/\n$/, '')
    const copyLabel = t('notes.copy')
    const insertLabel = t('notes.insert')
    return <div className={styles.command} data-note-command {...position}>
      <div className={styles.toolbar}><span><Terminal size={13} />{language.slice(9)}</span><div>
        <Tooltip title={copyLabel} trigger={['hover', 'focus']}>
          <Button type="text" size="small" aria-label={copyLabel} icon={<Copy size={14} aria-hidden="true" />}
            onClick={() => void writeClipboardText(text).catch(reason => message.error(String(reason)))} />
        </Tooltip>
        {rendering?.target && <Tooltip title={insertLabel} trigger={['hover', 'focus']}>
          <span className={styles['toolbar-action']}>
            <Button size="small" type="text" aria-label={insertLabel} icon={<SquareTerminal size={15} aria-hidden="true" />}
              disabled={rendering.busy || !rendering.target.id || !text.trim()} onClick={() => rendering.choose(text)} />
          </span>
        </Tooltip>}
      </div></div>
      <pre data-note-search-content={rendering?.searchPositions || undefined}><code>{text}</code></pre>
    </div>
  },
  img: ({alt}) => <span>{alt}</span>,
  a: function NoteLink({href, children}) {
    const onOpenLink = useContext(noteRendering)?.onOpenLink
    return href && /^https?:\/\//i.test(href) && onOpenLink
      ? <a href={href} onClick={event => {event.preventDefault(); onOpenLink(href)}}>{children}</a>
      : <span>{children}</span>
  },
}

export function NoteMarkdown({body, onOpenLink, target, revision, noteId, searchPositions}: {
  body: string; onOpenLink?: (url: string) => void; target?: NoteCommandTarget; revision?: string | number
  noteId?: string
  searchPositions?: boolean
}) {
  const forwarding = useContext(NoteForwardContext)
  const hasForwarding = Boolean(forwarding)
  const forwards = useMemo(() => {
    const blocks = new Map<number, NoteForwardBlock>()
    if (!hasForwarding || !noteId || typeof revision !== 'number' || !body.includes('termous-forward')) return blocks
    for (const node of parseNoteMarkdown(body).children) {
      const block = node.type === 'code' ? forwardBlock(body, node) : undefined
      if (block) blocks.set(block.offset, block)
    }
    return blocks
  }, [body, noteId, revision, hasForwarding])
  const [review, setReview] = useState<NoteCommandReview>()
  const active = useRef<AbortController | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const sourceRevision = noteId && revision !== undefined ? JSON.stringify([noteId, revision]) : revision ?? body
  const latest = useRef({target, revision: sourceRevision})
  latest.current = {target, revision: sourceRevision}
  const cancelSubmission = useCallback(() => {
    const request = active.current
    if (!request) return
    // 隐藏的面板仍保留状态，需立即释放旧核验，避免恢复后被挂起的请求占住。
    active.current = undefined
    request.abort()
    setBusy(false)
  }, [])
  useEffect(() => cancelSubmission, [cancelSubmission])
  function choose(text: string) {
    if (!target || active.current) return
    const binding = target.capture()
    const draft = {original: text, text, targetId: target.id, revision: sourceRevision, binding}
    if (binding === undefined || !isTerminalDraftSafe(text) || (target.maxBytes && new TextEncoder().encode(text).length > target.maxBytes)) setReview(draft)
    else void submit(draft)
  }
  function isCurrent(draft: NoteCommandReview) {
    const {target, revision} = latest.current
    return !!target && draft.binding !== undefined && target.id === draft.targetId &&
      revision === draft.revision && target.capture() === draft.binding
  }
  async function submit(draft: NoteCommandReview) {
    if (active.current || !target || !isCurrent(draft) || !isTerminalDraftSafe(draft.text)) return
    const abort = new AbortController()
    active.current = abort
    setBusy(true)
    try {
      const allowed = !target.verify || await target.verify(abort.signal)
      if (abort.signal.aborted) return
      if (!allowed || !isCurrent(draft)) {setReview({...draft, error: 'targetChanged'}); return}
      const result = latest.current.target!.insert(draft.text, draft.binding!)
      if (result === true) setReview(undefined)
      else setReview({...draft, error: result === 'queue_full' ? 'queueFull' : 'terminalUnavailable'})
    } catch {
      if (!abort.signal.aborted) setReview({...draft, error: 'verifyFailed'})
    } finally {
      if (active.current === abort) {
        active.current = undefined
        setBusy(false)
      }
    }
  }
  return <div className={styles.body}>
    {forwarding && !forwarding.remote && <NoteForwardPendingActions />}
    <noteRendering.Provider value={{forwards, noteId, revision, target, busy, choose, onOpenLink, searchPositions}}>
      <Markdown skipHtml remarkPlugins={markdownPlugins} rehypePlugins={searchPositions ? searchPlugins : undefined}
        components={markdownComponents}>{body}</Markdown>
    </noteRendering.Provider>
    {review && <NoteCommandDraft review={review} current={isCurrent(review)} busy={busy} maxBytes={target?.maxBytes}
      change={text => setReview({...review, text, error: undefined})} cancel={() => {
        cancelSubmission()
        setReview(undefined)
      }} confirm={() => void submit(review)} />}
  </div>
}
