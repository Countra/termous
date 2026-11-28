import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button, Modal, Tabs, type TabsRef } from 'antd'
import { BookOpen, ListTree, Plug, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { codingAgentEngineId, type CodingAgentCatalogEntry } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { modalSurfaceStyles, uiStyles } from '#shared/ui'
import { codingAgentEnginePresentation } from '../../engines/enginePresentation'
import { CodingAgentSessionCatalog, type CodingAgentCatalogKind } from './CodingAgentSessionCatalog'
import { CodingAgentSessionOverview, type CodingAgentSessionOverviewProps } from './CodingAgentSessionOverview'
import styles from './CodingAgentSessionDetails.module.scss'

export type CodingAgentSessionDetailsTab = 'overview' | CodingAgentCatalogKind
const tabs = [
  { key: 'overview', icon: ListTree, label: 'sessionOverview' },
  { key: 'skills', icon: BookOpen, label: 'skills' },
  { key: 'mcp', icon: Plug, label: 'mcp' },
] as const

export function CodingAgentSessionDetailsDialog({ api, initialTab = 'overview', close, ...overview }: CodingAgentSessionOverviewProps & {
  api: CodingAgentGateway
  initialTab?: CodingAgentSessionDetailsTab
  close: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const tabsRef = useRef<TabsRef>(null)
  const [tab, setTab] = useState<CodingAgentSessionDetailsTab>(initialTab)
  const [revision, setRevision] = useState(0)
  const { session, connection } = overview
  const { Icon, name } = codingAgentEnginePresentation(codingAgentEngineId(connection))
  const { source_id, generation } = connection
  const connected = connection.state === 'connected'
  const kind = tab === 'overview' ? undefined : tab
  const target = kind === 'skills' ? session.directory : session.id
  const canReadCatalog = connected && !!target && (kind === 'skills' || kind === 'mcp' && session.loaded)
  const request = useMemo(() => kind && canReadCatalog ? { kind, target, scope: { source_id, generation }, revision, sessionId: session.id } : undefined,
    [kind, canReadCatalog, target, source_id, generation, revision, session.id])
  const [result, setResult] = useState<{ request: typeof request; entries: CodingAgentCatalogEntry[]; error?: string }>()
  const catalog = request && result?.request === request ? result : undefined
  const catalogLoading = !!request && !catalog

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    void api.catalog(request.scope, request.kind, request.target, controller.signal, request.sessionId).then(entries => {
      if (!controller.signal.aborted) setResult({ request, entries })
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setResult({ request, entries: [], error: cause instanceof Error ? cause.message : String(cause) })
    })
    return () => controller.abort()
  }, [api, request])

  const refreshCatalog = () => setRevision(value => value + 1)
  const busy = kind ? catalogLoading : overview.loading
  const unavailable = !connected ? t('codingAgent.sessionCatalogDisconnected')
    : kind === 'mcp' && !session.loaded ? t('codingAgent.sessionMcpNeedsResume')
      : !target ? t('codingAgent.sessionSkillsNeedDirectory') : undefined

  return <Modal open centered title={t('codingAgent.details')} width={780} rootClassName={modalSurfaceStyles.root} className={styles.dialog}
    classNames={{ container: styles.container, header: styles.header, body: styles.body, footer: styles.footer }} onCancel={close} footer={<>
      <Button icon={<RefreshCw size={14} aria-hidden="true" />} loading={busy && { delay: 200 }}
        disabled={busy || !connected || (!!kind && !canReadCatalog)} onClick={kind ? refreshCatalog : overview.refresh}>{t('codingAgent.refresh')}</Button>
      <Button type="primary" onClick={close}>{t('codingAgent.close')}</Button>
    </>}>
    <header className={styles.identity}>
      <span className={styles['engine-icon']} aria-hidden="true"><Icon size={21} /></span>
      <div className={styles['identity-copy']}>
        <strong>{session.title || session.preview || t('codingAgent.untitled')}</strong>
        <span>{name}</span>
      </div>
      <span className={styles['session-status']}>{t(`codingAgent.${session.status}`, { defaultValue: session.status })}</span>
    </header>
    <Tabs id={id} ref={tabsRef} activeKey={tab} className={`${styles.tabs} ${uiStyles['compact-line-tabs']}`}
      classNames={{ header: styles.navigation, body: styles.scroll }}
      onChange={key => {
        setTab(key as CodingAgentSessionDetailsTab)
        const scroll = tabsRef.current?.nativeElement?.querySelector<HTMLElement>(`.${styles.scroll}`)
        if (scroll) scroll.scrollTop = 0
      }}
      items={tabs.map(({ key, icon: TabIcon, label }) => ({
        key,
        label: <span className={styles['tab-label']}><TabIcon size={14} aria-hidden="true" />{t(`codingAgent.${label}`)}</span>,
        children: key === tab && (kind
          ? <CodingAgentSessionCatalog kind={kind} entries={catalog?.entries ?? []} loading={catalogLoading}
            error={catalog?.error} unavailable={unavailable} refresh={refreshCatalog} />
          : <CodingAgentSessionOverview {...overview} />),
      }))} />
  </Modal>
}
