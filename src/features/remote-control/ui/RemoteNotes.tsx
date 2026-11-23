import { useEffect, useRef, useState } from 'react'
import { Button, Drawer, Empty, Input, Space, Spin } from 'antd'
import { ArrowLeft, BookOpen, ChevronRight, FileText, RefreshCw, Search } from 'lucide-react'
import { NoteMarkdown, type NoteInputBinding } from '#entities/note'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { listNotes, readNote, type NotePage, type ReadNote } from '../model/remoteNotes'
import { remoteErrorText, type RemoteCopy } from '../model/copy'
import { RemoteFeedback } from './RemoteFeedback'
import styles from './RemoteRetainedFiles.module.scss'

type Props = { client: RemoteClient, copy: RemoteCopy, capture?: () => NoteInputBinding | undefined, onInsert?: (text: string, binding: NoteInputBinding) => boolean | 'queue_full' }

export function RemoteNotes({ client, copy, capture, onInsert }: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <Button type="text" icon={<BookOpen size={16} />} aria-expanded={open} onClick={() => setOpen(true)}>{copy.notes}</Button>
    <Drawer open={open} title={copy.notes} onClose={() => setOpen(false)} size="min(580px, 100vw)" destroyOnHidden>
      {open && <NoteReader client={client} copy={copy} capture={capture} onInsert={onInsert && ((text, binding) => {
        const accepted = onInsert(text, binding)
        if (accepted === true) setOpen(false)
        return accepted
      })} />}
    </Drawer>
  </>
}

function NoteReader({ client, copy, capture, onInsert }: Props) {
  const [search, setSearch] = useState(''), [query, setQuery] = useState('')
  const [pages, setPages] = useState([0]), [id, setID] = useState('')
  const [page, setPage] = useState<NotePage>(), [note, setNote] = useState<ReadNote>()
  const [error, setError] = useState<unknown>()
  const [revision, setRevision] = useState(0)
  const invalidation = useRef(0)
  const documentRead = useRef(0)
  const offset = pages[pages.length - 1]!
  const refresh = () => { setRevision(n => n + 1) }
  function readFailed(reason: unknown) {
    if (reason instanceof RemoteError && ['remote_resource_forbidden', 'remote_access_denied', 'remote_stale', 'remote_connection_unavailable'].includes(reason.code)) setNote(undefined)
    setPage(undefined)
    setError(reason)
  }
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search); setPages([0]) }, 220)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => {
    const stop = client.onEvent(event => { if (event.type === 'notes_invalidated') {invalidation.current++; refresh()} })
    window.addEventListener('focus', refresh)
    return () => { stop(); window.removeEventListener('focus', refresh) }
  }, [client])
  useEffect(() => {
    const abort = new AbortController()
    setError(undefined); setPage(undefined)
    let last: ReadNote | undefined
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      const read = id ? ++documentRead.current : undefined
      try {
        if (id) {
          const result = await readNote(client, id, abort.signal, last)
          if (abort.signal.aborted || read !== documentRead.current) return
          if (last !== result) { setNote(result); last = result }
        } else {
          const result = await listNotes(client, offset, query)
          if (abort.signal.aborted) return
          setPage(result)
        }
        setError(undefined)
      } catch (reason) {
        if (abort.signal.aborted || (read !== undefined && read !== documentRead.current)) return
        last = undefined
        readFailed(reason)
      } finally {
        if (!abort.signal.aborted && !document.hidden) timer = setTimeout(() => void load(), 15000)
      }
    }
    void load()
    return () => { abort.abort(); clearTimeout(timer) }
  }, [client, id, offset, query, revision])
  return <section className={styles.content}>
    <Space>
      {id ? <Button icon={<ArrowLeft size={15} />} onClick={() => { setNote(undefined); setID('') }}>{copy.notes}</Button>
        : <Input prefix={<Search size={14} />} value={search} maxLength={128} placeholder={copy.searchNotes} aria-label={copy.searchNotes} onChange={event => setSearch(event.target.value)} allowClear />}
      <Button type="text" icon={<RefreshCw size={15} />} aria-label={copy.refresh} onClick={refresh} />
    </Space>
    {Boolean(error) && <RemoteFeedback message={remoteErrorText(copy, error)} />}
    {!error && (!note || note.id !== id) && !page && <Spin />}
    {note && note.id === id && <article key={note.id}>
      <h2>{note.title}</h2>
      <NoteMarkdown body={note.body} noteId={note.id} revision={note.revision ?? note.body} target={onInsert && capture ? {
        id: client.connection.id, capture, insert: onInsert, maxBytes: 16384,
        verify: async signal => {
          const access = invalidation.current
          const read = ++documentRead.current
          try {
            // 首片也重新验证主机授权。仅运行地址改变时文档摘要会变化，正文草稿仍然有效。
            const current = await readNote(client, note.id, signal, note)
            if (signal.aborted || read !== documentRead.current || access !== invalidation.current) return false
            setNote(current); setError(undefined)
            return current.revision === note.revision && current.body === note.body
          } catch (reason) {
            if (!signal.aborted && read === documentRead.current) readFailed(reason)
            throw reason
          }
        },
      } : undefined} />
      {note.addresses.length > 0 && <section><h3>{copy.noteAddresses}</h3>
        {note.addresses.map((address, index) => <p key={index}><code>{address}</code></p>)}</section>}
    </article>}
    {page && <>
      {page.items.length === 0 && <Empty description={copy.noNotes} />}
      {page.items.map(item => <button key={item.id} type="button" className={styles.record} onClick={() => setID(item.id)}>
        <span className={styles['record-icon']}><FileText size={18} /></span><span className={styles['record-copy']}><strong>{item.title}</strong><span>{[item.group,...item.tags].filter(Boolean).join(' · ')}</span></span><ChevronRight size={15} />
      </button>)}
      <Space>{pages.length > 1 && <Button onClick={() => setPages(pages.slice(0,-1))}>{copy.previousPage}</Button>}{page.nextOffset > offset && <Button onClick={() => setPages([...pages,page.nextOffset])}>{copy.nextPage}</Button>}</Space>
    </>}
  </section>
}
