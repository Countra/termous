import { useEffect, useId, useMemo, useState } from 'react'
import { Button, Empty, Input, Switch } from 'antd'
import { Archive, LoaderCircle, MessageSquare, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSession } from '#common/coding-agent'
import styles from './CodingAgentSessions.module.scss'

export function CodingAgentSessionList({ sessions, selected, archived, next, query, select, search, setArchived, more, create }: {
  sessions: CodingAgentSession[]; selected: string; archived: boolean; next?: string; query: string
  select: (id: string) => void; search: (value: string) => void; setArchived: (value: boolean) => void; more: () => Promise<void>; create: () => void
}) {
  const { t, i18n } = useTranslation(), id = useId()
  const [draftQuery, setDraftQuery] = useState(query)
  useEffect(() => { setDraftQuery(query) }, [query])
  const formatter = useMemo(() => new Intl.DateTimeFormat(i18n?.language || undefined, { month: 'short', day: 'numeric' }), [i18n?.language])
  return <div className={styles.list}>
    <div className={styles.heading}><strong>{t('codingAgent.history')}</strong><Button type="text" size="small" aria-label={t('codingAgent.newSession')} icon={<Plus size={17} />} onClick={create} /></div>
    <Input.Search value={draftQuery} onChange={event => setDraftQuery(event.target.value)} aria-label={t('codingAgent.search')} placeholder={t('codingAgent.search')} allowClear onSearch={search} className={styles.search} />
    <div className={styles.archive}><Archive size={13} /><label htmlFor={id}>{t('codingAgent.archived')}</label><Switch id={id} size="small" checked={archived} onChange={setArchived} /></div>
    <div className={styles.sessions}>
      {sessions.map(session => <button key={session.id} type="button" className={styles.session} aria-current={session.id === selected ? 'true' : undefined} onClick={() => select(session.id)}>
        <span className={styles.title}>{['inProgress', 'active'].includes(session.status) ? <LoaderCircle size={14} className={styles.active} /> : <MessageSquare size={14} />}<strong>{session.title || session.preview || t('codingAgent.untitled')}</strong></span>
        <span className={styles.meta}><span title={session.directory}>{session.directory.replace(/[/\\]+$/, '').split(/[\\/]/).pop() || session.directory}</span><time dateTime={new Date(session.updated_at * 1000).toISOString()}>{formatter.format(session.updated_at * 1000)}</time></span>
      </button>)}
      {!sessions.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.noSessions')} />}
      {next && <Button block type="text" onClick={() => void more()}>{t('codingAgent.more')}</Button>}
    </div>
  </div>
}
