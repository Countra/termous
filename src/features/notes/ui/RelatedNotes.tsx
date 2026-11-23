import { Alert, Button, Spin } from 'antd'
import { ArrowLeft, BookOpen, FileText, RefreshCw } from 'lucide-react'
import { useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { matchesNoteTerminal, NoteNavigation, type NoteFilter, type NoteGateway, type NoteInputBinding, type NoteResource } from '#entities/note'
import { useNoteList, useNoteDetail } from '../model/useNoteLibrary'
import { NoteReader } from './NoteReader'
import { NoteReferences } from './NoteReferences'
import styles from './Notes.module.scss'

export function RelatedNotes({ api, sshId, hostId, resources, capture, insert, syncEpoch }: {
  api: NoteGateway; sshId?: string; hostId: string; resources: NoteResource[]
  capture?: () => NoteInputBinding | undefined; insert?: (text: string, binding: NoteInputBinding) => boolean; syncEpoch: number
}) {
  const { t } = useTranslation()
  const openLibrary = useContext(NoteNavigation)
  const [epoch, setEpoch] = useState(0)
  const [id, setId] = useState('')
  const filter = useMemo<NoteFilter>(() => ({kind: sshId ? 'ssh_profile' : 'host', resource_id: sshId || hostId, host_id: hostId}), [hostId, sshId])
  const list = useNoteList(api, filter, epoch + syncEpoch)
  const detail = useNoteDetail(api, id, epoch + syncEpoch)
  const linked = detail?.note && matchesNoteTerminal(detail.note.references ?? [], {kind: 'ssh', status: 'connected', host_id: hostId, ssh_profile_id: sshId})
  return <section className={styles.related}>
    <header className={styles['group-header']}>
      {id ? <Button type="text" size="small" icon={<ArrowLeft size={14} />} onClick={() => setId('')}>{t('notes.back')}</Button> : <h3>{t('notes.related')}</h3>}
      <div className={styles.actions}><Button size="small" type="text" aria-label={t('notes.refresh')} icon={<RefreshCw size={15} />} onClick={() => setEpoch(v => v + 1)} />
        {openLibrary && <Button size="small" type="text" title={t('notes.openLibrary')} aria-label={t('notes.openLibrary')} icon={<BookOpen size={15} />} onClick={() => openLibrary({kind: sshId ? 'ssh_profile' : 'host', id: sshId || hostId})} />}</div>
    </header>
    {id && detail?.error && <Alert type="error" title={detail.error} />}
    {id ? detail?.note ? linked ? <NoteReader key={id} note={detail.note} capture={capture}
      references={<NoteReferences references={detail.note.references} resources={resources} />}
      verify={detail.verify}
      insert={insert && ((text, _id, binding) => insert(text, binding))} /> : <p className={styles.muted}>{t('notes.unlinked')}</p> : !detail?.error && <Spin size="small" /> :
      <>{list.items.map(note => <button className={styles['list-item']} key={note.id} onClick={() => setId(note.id)}>
        <FileText size={16} /><span><strong>{note.title}</strong>{!!note.tags?.length && <small>{note.tags.join(' · ')}</small>}</span>
      </button>)}{list.error && <Alert type="error" title={list.error} />}
        {!list.loading && !list.items.length && !list.error && <p className={styles.muted}>{t('notes.relatedEmpty')}</p>}
        {list.loading && <Spin size="small" />}{list.next !== undefined && <Button size="small" disabled={list.loading} onClick={() => void list.load(list.next)}>{t('notes.loadMore')}</Button>}</>}
  </section>
}
