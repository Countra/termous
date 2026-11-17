import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, Modal, Tabs } from 'antd'
import { useTranslation } from 'react-i18next'
import { modalSurfaceStyles } from '#shared/ui'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentAction, CodingAgentCatalogEntry, CodingAgentCommand, CodingAgentQueuePage, CodingAgentScope, CodingAgentSession, CodingAgentUsage } from '#common/coding-agent'
import styles from './CodingAgent.module.scss'

export function CodingAgentDetails({ api, scope, session, usage, command, onError, version, initialTab = 'queue' }: { initialTab?: 'queue' | 'skills' | 'mcp'; version: number; api: CodingAgentGateway; scope: CodingAgentScope; session: CodingAgentSession; usage?: CodingAgentUsage; command: (action: CodingAgentAction, body?: Partial<CodingAgentCommand>) => Promise<unknown>; onError: (error: string) => void }) {
  const { t } = useTranslation(), [tab, setTab] = useState<string>(initialTab), [catalog, setCatalog] = useState<CodingAgentCatalogEntry[]>([]), [queue, setQueue] = useState<CodingAgentQueuePage>({ items: [] }), [error, setError] = useState(''), [revision, setRevision] = useState(0), [edit, setEdit] = useState<{ id: string; text: string }>(), [modal, holder] = Modal.useModal()
  const requestScope = useMemo(() => ({ source_id: scope.source_id, generation: scope.generation }), [scope.source_id, scope.generation])
  const pageRequest = useRef<AbortController | undefined>(undefined)
  const readVersion = useRef(0)
  const [loadingMore, setLoadingMore] = useState(false)
  useEffect(() => {
    readVersion.current++
    pageRequest.current?.abort(); pageRequest.current = undefined; setLoadingMore(false)
    const controller = new AbortController(); setError(''); setCatalog([]); setQueue({ items: [] })
    const reading = tab === 'queue' ? api.queue(requestScope, session.id, undefined, controller.signal).then((value) => { if (!controller.signal.aborted) setQueue(value) }) : api.catalog(requestScope, tab === 'skills' ? 'skills' : 'mcp', tab === 'skills' ? session.directory : session.id, controller.signal).then((value) => { if (!controller.signal.aborted) setCatalog(value) })
    void reading.catch((e: Error) => { if (!controller.signal.aborted) setError(e.message) })
    return () => { controller.abort(); pageRequest.current?.abort() }
  }, [api, requestScope, session.id, session.directory, tab, revision, version])
  async function more() {
    if (!queue.next_cursor || pageRequest.current) return
    const controller = new AbortController(), started = readVersion.current
    pageRequest.current = controller; setLoadingMore(true)
    try {
      const page = await api.queue(requestScope, session.id, queue.next_cursor, controller.signal)
      if (controller.signal.aborted || started !== readVersion.current) return
      setQueue((current) => ({ ...page, items: [...current.items, ...page.items.filter((item) => !current.items.some((existing) => existing.id === item.id))] }))
    } catch (e) { if (!controller.signal.aborted && started === readVersion.current) setError(e instanceof Error ? e.message : String(e)) }
    finally { if (pageRequest.current === controller) { pageRequest.current = undefined; setLoadingMore(false) } }
  }
  async function act(action: CodingAgentAction, body: Partial<CodingAgentCommand>) { try { await command(action, body); setRevision((n) => n + 1); setEdit(undefined) } catch (e) { onError(e instanceof Error ? e.message : String(e)); throw e } }
  return <aside className={styles.details}>
    {holder}<h3>{t('codingAgent.details')}</h3><p className={styles.directory}>{session.directory}</p>
    <dl className={styles.usage}><dt>{t('codingAgent.input')}</dt><dd>{usage?.input_tokens?.toLocaleString() ?? '—'}</dd><dt>{t('codingAgent.output')}</dt><dd>{usage?.output_tokens?.toLocaleString() ?? '—'}</dd><dt>{t('codingAgent.total')}</dt><dd>{usage?.total_tokens?.toLocaleString() ?? '—'}</dd></dl>
    <Tabs activeKey={tab} onChange={setTab} size="small" items={[{ key: 'queue', label: t('codingAgent.queueTitle') }, { key: 'skills', label: 'Skills' }, { key: 'mcp', label: 'MCP' }]} />
    <Button size="small" onClick={() => setRevision((n) => n + 1)}>{t('codingAgent.refresh')}</Button>
    {error && <Alert type="info" title={error} />}
    {tab === 'queue' ? <>
      {queue.items.map((item, index) => <div key={item.id} className={styles['queue-item']}><p>{item.text}</p><div className={styles.actions}>
        <Button size="small" disabled={!item.editable} title={!item.editable ? t('codingAgent.mixedQueue') : undefined} onClick={() => setEdit({ id: item.id, text: item.text })}>{t('codingAgent.edit')}</Button><Button size="small" onClick={() => void act('queue-delete', { queue_id: item.id }).catch(() => undefined)}>{t('codingAgent.remove')}</Button>
        {index > 0 && <Button size="small" disabled={!!queue.next_cursor} onClick={() => { const ids = queue.items.map((i) => i.id); [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]]; void act('queue-reorder', { queue_ids: ids }).catch(() => undefined) }}>{t('codingAgent.moveUp')}</Button>}
      </div></div>)}
      {queue.next_cursor && <><small>{t('codingAgent.queueOrderHint')}</small><Button loading={loadingMore} onClick={() => void more()}>{t('codingAgent.more')}</Button></>}
      {queue.items.length > 0 && <Button onClick={() => { modal.confirm({ rootClassName: modalSurfaceStyles.root, title: t('codingAgent.queueContinue'), content: t('codingAgent.confirmResume'), onOk: () => act('queue-start', { confirmed: true }) }) }}>{t('codingAgent.queueContinue')}</Button>}
    </> : catalog.map((item) => <div key={item.id} className={styles['catalog-item']}><strong>{item.name}</strong><p>{item.description}</p><small>{item.status}</small></div>)}
    {!error && !(tab === 'queue' ? queue.items.length : catalog.length) && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.noCatalog')} />}
    <Modal rootClassName={modalSurfaceStyles.root} open={!!edit} title={t('codingAgent.edit')} onCancel={() => setEdit(undefined)} onOk={() => { if (edit) void act('queue-update', { queue_id: edit.id, input: { text: edit.text } }).catch(() => undefined) }} destroyOnHidden><Input.TextArea value={edit?.text ?? ''} onChange={(e) => setEdit((v) => v && { ...v, text: e.target.value })} autoSize={{ minRows: 3, maxRows: 10 }} /></Modal>
  </aside>
}
