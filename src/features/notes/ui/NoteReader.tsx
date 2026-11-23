import { App, Button, Select } from 'antd'
import { ExternalLink } from 'lucide-react'
import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteForwardNavigation, NoteMarkdown, noteForwardUrl, noteResourceKey, type Note, type NoteInputBinding, type NoteResource } from '#entities/note'
import type { ForwardInstance } from '#entities/forward'
import { getTermousBridge } from '#shared/bridge'
import styles from './Notes.module.scss'

export function NoteReader({ note, resources, forwards, insert, capture, verify, terminalTargets }: {
  note: Note; resources: NoteResource[]; forwards: ForwardInstance[]
  insert?: (text: string, sessionId: string | undefined, binding: NoteInputBinding) => boolean
  capture?: (sessionId?: string) => NoteInputBinding | undefined
  verify?: (signal: AbortSignal) => Promise<boolean>
  terminalTargets?: {value: string; label: string}[]
}) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const openForward = useContext(NoteForwardNavigation)
  const [chosen, setChosen] = useState<string>()
  const sessionId = terminalTargets?.length === 1 ? terminalTargets[0].value :
    terminalTargets?.find(target => target.value === chosen)?.value
  async function openUrl(url: string) {
    try {
      if (!(await getTermousBridge()?.external?.openUrl(url))?.ok) throw new Error(t('notes.linkFailed'))
    } catch (reason) { void message.error(String(reason)) }
  }
  return <article className={styles.reader}>
    <header>
      <h2>{note.title}</h2>
      <small>{t('notes.updated')} {new Date(note.updated_at).toLocaleString()}</small>
      {!!note.tags?.length && <div className={styles.tags}>{note.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
    </header>
    {!!terminalTargets?.length && <Select className={styles.targets} aria-label={t('notes.chooseTerminal')} placeholder={t('notes.chooseTerminal')}
      options={terminalTargets} value={sessionId} onChange={setChosen} />}
    {!note.body && <small>{t('notes.emptyBody')}</small>}
    <NoteMarkdown body={note.body} noteId={note.id} onOpenLink={url => void openUrl(url)} revision={note.revision}
      target={insert && capture && (!terminalTargets || terminalTargets.length > 0) ? {id: terminalTargets ? sessionId || '' : note.id, capture: () => capture(sessionId), verify,
        insert: (text, binding) => insert(text, sessionId, binding)} : undefined} />
    {!!note.references?.length && <section><h3>{t('notes.resource')}</h3>
      {note.references.map(reference => {
        const key = noteResourceKey(reference)
        const target = resources.find(item => noteResourceKey(item) === key)
        const url = noteForwardUrl(reference, forwards, target?.forwardRoute)
        return <div className={styles.reference} key={key}><span><small>{t(`notes.${reference.kind}`)}</small> {target?.label || t('notes.missing')}</span>
          {url && target ? <Button type="link" size="small" icon={<ExternalLink size={14} />} onClick={() => void openUrl(url)}>{url}</Button> :
            reference.scheme && <small>{t('notes.inactive')}</small>}
          {openForward && target && reference.kind === 'forward_profile' &&
            <Button type="link" size="small" onClick={() => openForward(reference.id)}>{t('notes.openForward')}</Button>}
        </div>
      })}
    </section>}
  </article>
}
