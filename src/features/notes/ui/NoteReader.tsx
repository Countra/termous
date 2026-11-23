import { App, Button } from 'antd'
import { ChevronRight, ExternalLink, FolderOpen, Link2, Monitor, Route, Server, Terminal } from 'lucide-react'
import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteForwardNavigation, NoteMarkdown, noteForwardUrl, noteResourceKey, type Note, type NoteInputBinding, type NoteResource, type NoteResourceKind } from '#entities/note'
import type { ForwardInstance } from '#entities/forward'
import { getTermousBridge } from '#shared/bridge'
import { SelectControl } from '#shared/ui'
import styles from './Notes.module.scss'

const resourceIcons = { host: Server, ssh_profile: Terminal, file_profile: FolderOpen, desktop_profile: Monitor, forward_profile: Route } satisfies Record<NoteResourceKind, typeof Server>

export function NoteReader({ note, resources, forwards, insert, capture, verify, terminalTargets, variant }: {
  note: Note; resources: NoteResource[]; forwards: ForwardInstance[]
  insert?: (text: string, sessionId: string | undefined, binding: NoteInputBinding) => boolean
  capture?: (sessionId?: string) => NoteInputBinding | undefined
  verify?: (signal: AbortSignal) => Promise<boolean>
  terminalTargets?: {value: string; label: string}[]
  variant?: 'library'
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
  return (
    <article className={styles.reader} data-variant={variant}>
      <header className={styles['reader-heading']}>
        <h2>{note.title}</h2>
        <div className={styles['reader-meta']}>
          <small>{t('notes.updated')} <time dateTime={note.updated_at}>{new Date(note.updated_at).toLocaleString()}</time></small>
          {!!note.tags?.length && <div className={styles.tags}>
            {note.tags.map(tag => <span key={tag}>#{tag}</span>)}
          </div>}
        </div>
      </header>
      {!!terminalTargets?.length && <div className={styles.targets}>
        <Terminal size={16} />
        <SelectControl aria-label={t('notes.chooseTerminal')} placeholder={t('notes.chooseTerminal')}
          options={terminalTargets} value={sessionId} onChange={setChosen} />
      </div>}
      <div className={styles['reader-body']}>
        {!note.body && <small>{t('notes.emptyBody')}</small>}
        <NoteMarkdown body={note.body} noteId={note.id} onOpenLink={url => void openUrl(url)} revision={note.revision}
          target={insert && capture && (!terminalTargets || terminalTargets.length > 0) ? {
            id: terminalTargets ? sessionId || '' : note.id,
            capture: () => capture(sessionId),
            verify,
            insert: (text, binding) => insert(text, sessionId, binding),
          } : undefined} />
      </div>
      {!!note.references?.length && <details className={styles['reader-references']} open>
        <summary>
          <Link2 size={16} /><span>{t('notes.resource')}</span>
          <ChevronRight size={14} className={styles.chevron} />
        </summary>
        <ul className={styles['reference-list']}>
          {note.references.map(reference => {
            const key = noteResourceKey(reference)
            const target = resources.find(item => noteResourceKey(item) === key)
            const url = noteForwardUrl(reference, forwards, target?.forwardRoute)
            const Icon = resourceIcons[reference.kind] ?? Link2
            return (
              <li className={styles.reference} key={key}>
                <Icon size={16} className={styles['resource-icon']} />
                <div className={styles['reference-copy']}>
                  <small>{t(`notes.${reference.kind}`)}</small>
                  <strong>{target?.label || t('notes.missing')}</strong>
                  {url && target ?
                    <Button type="link" size="small" icon={<ExternalLink size={13} />} onClick={() => void openUrl(url)}>{url}</Button> :
                    reference.scheme && <small>{t('notes.inactive')}</small>}
                </div>
                {openForward && target && reference.kind === 'forward_profile' &&
                  <Button type="text" size="small" onClick={() => openForward(reference.id)}>{t('notes.openForward')}</Button>}
              </li>
            )
          })}
        </ul>
      </details>}
    </article>
  )
}
