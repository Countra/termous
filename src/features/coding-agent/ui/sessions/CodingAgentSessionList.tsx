import { useEffect, useId, useMemo, useState } from 'react'
import { Button, Empty, Input, Switch } from 'antd'
import { Archive, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSession } from '#common/coding-agent'
import { CodingAgentSessionRow } from './CodingAgentSessionRow'
import styles from './CodingAgentSessions.module.scss'

export function CodingAgentSessionList({ sessions, selected, archived, next, query, showSearch = true, select, search, setArchived, more, create, rename, properties, deleteAction }: {
  sessions: CodingAgentSession[]; selected: string; archived: boolean; next?: string; query: string; showSearch?: boolean
  select: (id: string) => void; search: (value: string) => void; setArchived: (value: boolean) => void; more: () => Promise<void>; create: () => void
  rename: (session: CodingAgentSession) => void; properties: (session: CodingAgentSession) => void
  deleteAction?: (session: CodingAgentSession) => (() => void) | undefined
}) {
  const { t, i18n } = useTranslation(), id = useId()
  const [draftQuery, setDraftQuery] = useState(query)
  useEffect(() => { setDraftQuery(query) }, [query])
  const formatter = useMemo(() => new Intl.DateTimeFormat(i18n?.language || undefined, { month: 'short', day: 'numeric' }), [i18n?.language])
  return <div className={styles.list}>
    <div className={styles.heading}><strong>{t('codingAgent.history')}</strong><Button type="text" size="small" aria-label={t('codingAgent.newSession')} icon={<Plus size={17} />} onClick={create} /></div>
    {showSearch && <Input.Search value={draftQuery} onChange={event => setDraftQuery(event.target.value)} aria-label={t('codingAgent.search')} placeholder={t('codingAgent.search')} allowClear onSearch={search} className={styles.search} />}
    <div className={styles.archive}><Archive size={13} /><label htmlFor={id}>{t('codingAgent.archived')}</label><Switch id={id} size="small" checked={archived} onChange={setArchived} /></div>
    <div className={styles.sessions}>
      {sessions.map(session => <CodingAgentSessionRow key={session.id} session={session} selected={session.id === selected} formatter={formatter}
        select={() => select(session.id)} rename={() => rename(session)} properties={() => properties(session)}
        deleteSession={deleteAction?.(session)} />)}
      {!sessions.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.noSessions')} />}
      {next && <Button block type="text" className={styles['load-more']} onClick={() => void more()}>{t('codingAgent.more')}</Button>}
    </div>
  </div>
}
