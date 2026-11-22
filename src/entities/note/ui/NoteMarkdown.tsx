import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { App, Button } from 'antd'
import { Copy, Terminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { writeClipboardText } from '#shared/clipboard'
import { isTerminalDraftSafe } from '../model/noteActions'
import { NoteCommandDraft, type NoteCommandReview, type NoteCommandTarget } from './NoteCommandDraft'
import styles from './NoteMarkdown.module.scss'

const commandLanguage = /^language-(shell|sh|bash|zsh|fish|powershell|pwsh|cmd|bat|batch)$/i

export function NoteMarkdown({body, onOpenLink, target, revision}: {
  body: string; onOpenLink?: (url: string) => void; target?: NoteCommandTarget; revision?: string | number
}) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const [review, setReview] = useState<NoteCommandReview>()
  const active = useRef<AbortController | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const latest = useRef({target, revision})
  latest.current = {target, revision}
  useEffect(() => () => active.current?.abort(), [])
  function choose(text: string) {
    if (!target || active.current) return
    const binding = target.capture()
    const draft = {original: text, text, targetId: target.id, revision, binding}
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
      if (active.current === abort) {active.current = undefined; if (!abort.signal.aborted) setBusy(false)}
    }
  }
  return <div className={styles.body}><Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
    pre: ({node, children}) => {
      const code = node?.children[0]
      const classes = code?.type === 'element' && code.tagName === 'code' && code.properties.className
      const language = Array.isArray(classes) && classes.find(item => typeof item === 'string' && commandLanguage.test(item))
      const value = code?.type === 'element' && code.children[0]
      if (typeof language !== 'string' || (value && value.type !== 'text')) return <pre>{children}</pre>
      // mdast 转为 HTML 时额外追加一个换行；其余空白属于用户正文。
      const text = (value ? value.value : '').replace(/\r\n/g, '\n').replace(/\n$/, '')
      return <div className={styles.command} data-note-command>
        <div className={styles.toolbar}><span><Terminal size={13} />{language.slice(9)}</span><div>
          <Button type="text" size="small" aria-label={t('notes.copy')} title={t('notes.copy')} icon={<Copy size={14} />}
            onClick={() => void writeClipboardText(text).catch(reason => message.error(String(reason)))} />
          {target && <Button size="small" type="text" disabled={busy || !target.id || !text.trim()} onClick={() => choose(text)}>{t('notes.insert')}</Button>}
        </div></div>
        <pre><code>{text}</code></pre>
      </div>
    },
    img: ({ alt }) => <span>{alt}</span>,
    a: ({ href, children }) => href && /^https?:\/\//i.test(href) && onOpenLink
      ? <a href={href} onClick={event => { event.preventDefault(); onOpenLink(href) }}>{children}</a>
      : <span>{children}</span>,
  }}>{body}</Markdown>
    {review && <NoteCommandDraft review={review} current={isCurrent(review)} busy={busy} maxBytes={target?.maxBytes}
      change={text => setReview({...review, text, error: undefined})} cancel={() => {
        active.current?.abort(); active.current = undefined; setBusy(false); setReview(undefined)
      }} confirm={() => void submit(review)} />}
  </div>
}
