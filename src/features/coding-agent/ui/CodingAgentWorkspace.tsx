import { useState } from 'react'
import { Alert, Button, Drawer, Dropdown, Input, Modal, Spin } from 'antd'
import { CodeXml, FolderOpen, MoreHorizontal, PanelLeft, PanelRight, Plus, RefreshCw, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentScope, CodingAgentSession } from '#common/coding-agent'
import { getTermousBridge } from '#shared/bridge'
import { contextActionMenuPopupClassName, modalSurfaceStyles, SelectControl } from '#shared/ui'
import { useCodingAgent } from '../model/useCodingAgent'
import { useCodingAgentSettingsContext } from '../model/useSettingsContext'
import { CodingAgentSettingsDialog } from './settings/CodingAgentSettingsDialog'
import { fullAccessModeEnabled } from '../model/permissionPresets'
import { CodingAgentConnection } from './CodingAgentConnection'
import { CodingAgentComposer } from './composer/CodingAgentComposer'
import { CodingAgentDetails } from './CodingAgentDetails'
import { CodingAgentInteraction } from './CodingAgentInteraction'
import { CodingAgentTimeline } from './timeline/CodingAgentTimeline'
import { CodingAgentSessionList } from './sessions/CodingAgentSessionList'
import { CodingAgentSessionRenameDialog } from './sessions/CodingAgentSessionRenameDialog'
import { CodingAgentSessionPropertiesDialog } from './sessions/CodingAgentSessionPropertiesDialog'
import { CodingAgentFailureNotice } from './CodingAgentFailureNotice'
import styles from './CodingAgent.module.scss'

export function CodingAgentWorkspace({ api, target }: { api: CodingAgentGateway; target?: { source_id: string; session_id: string } }) {
  const { t } = useTranslation(), state = useCodingAgent(api, target), [modal, holder] = Modal.useModal()
  const [details, setDetails] = useState(false), [listOpen, setListOpen] = useState(false), [create, setCreate] = useState(false), [directory, setDirectory] = useState('')
  const [rename, setRename] = useState<{ scope: CodingAgentScope; session: CodingAgentSession }>()
  const [settingsOpen, setSettingsOpen] = useState(false), [detailTab, setDetailTab] = useState<'queue' | 'skills' | 'mcp'>('queue')
  const scope = state.snapshot.connection
  const session = state.selectedSession?.id === state.selected ? state.selectedSession : state.sessions.find((s) => s.id === state.selected) ?? state.snapshot.sessions.find((s) => s.id === state.selected)
  const configuration = useCodingAgentSettingsContext(api, scope, session?.directory ?? '', state.connected)
  const fullAccessEnabled = !!state.settings && fullAccessModeEnabled(state.settings.value)
  function openSettings() { configuration.refresh(); setSettingsOpen(true) }
  const running = session?.status === 'inProgress' || session?.status === 'active'
  const renameCurrent = rename?.scope.source_id === scope.source_id && rename?.scope.generation === scope.generation && state.connected
  const openRename = (value: CodingAgentSession) => { setListOpen(false); setRename({ scope, session: value }) }
  const openProperties = (value: CodingAgentSession) => { setListOpen(false); state.inspect(value) }
  const command = (action: CodingAgentAction, body?: Partial<CodingAgentCommand>) => state.command(action, body)
  const guarded = (action: CodingAgentAction) => modal.confirm({ rootClassName: modalSurfaceStyles.root, title: t(`codingAgent.${action}`, { defaultValue: action }), content: t(action === 'resume' ? 'codingAgent.confirmResume' : 'codingAgent.confirmShared'), okButtonProps: { danger: action === 'delete' }, onOk: () => command(action, { confirmed: true }) })
  async function start() { try { await state.command('start', { directory }); setCreate(false); if (state.settings) await state.saveSettings({ recent_directories: [directory, ...state.settings.value.recent_directories.filter((d) => d !== directory)].slice(0, 20) }) } catch { /* 保留目录及错误，用户可修正后重试。 */ } }
  const sessionList = () => <CodingAgentSessionList query={state.search} sessions={state.sessions} selected={state.selected} archived={state.archived} next={state.next} select={id => { state.select(id); setListOpen(false) }} search={state.setSearch} setArchived={state.setArchived} more={state.moreSessions} create={() => { setListOpen(false); setCreate(true) }} rename={openRename} properties={openProperties} />
  return <section className={styles.workspace} aria-label="Coding Agent">
    {holder}<header className={styles.header}><div className={styles.heading}><CodeXml size={18} /><h1>Coding Agent</h1><span className={styles['connection-status']} data-connected={state.connected}>{t(`codingAgent.${scope.state}`, { defaultValue: scope.state })}</span></div><div className={styles.actions}><Button type="text" aria-label={t('codingAgent.settingsTitle')} icon={<Settings2 size={16} />} disabled={!state.settings} onClick={() => openSettings()} />{state.connected && <><Button type="text" className={styles['mobile-list-button']} aria-label={t('codingAgent.history')} icon={<PanelLeft size={16} />} onClick={() => setListOpen(true)} /><Button type="text" aria-label={t('codingAgent.refresh')} icon={<RefreshCw size={15} />} onClick={() => { state.refresh(); configuration.refresh() }} /><Button type="text" size="small" loading={state.disconnecting} onClick={() => modal.confirm({ rootClassName: modalSurfaceStyles.root, title: t('codingAgent.disconnect'), content: t('codingAgent.confirmDisconnect'), okText: t('codingAgent.confirm'), cancelText: t('codingAgent.cancel'), onOk: state.disconnect })}>{t('codingAgent.disconnect')}</Button></>}</div></header>
    {state.snapshot.interactions.length > 0 && <div className={styles.pending}>{state.snapshot.interactions.map((i) => <Button key={i.id} size="small" onClick={() => state.select(i.session_id)}>{t('codingAgent.pending')}</Button>)}</div>}
    {state.error && <Alert className={styles.error} type="error" title={state.error} closable={{ onClose: () => state.setError('') }} action={<Button size="small" onClick={() => void state.reload()}>{t('codingAgent.retry')}</Button>} />}
    {state.operations.filter((o) => o.source_id === scope.source_id).map((operation) => <Alert key={operation.id} type="info" title={t(`codingAgent.operation${operation.state}`, { defaultValue: t('codingAgent.uncertain') })} description={operation.id} action={<Button size="small" onClick={() => void state.reconcile(operation)}>{t('codingAgent.checkOperation')}</Button>} />)}
    {target && target.source_id !== scope.source_id && state.connected && <Alert type="info" title={t('codingAgent.futureTarget')} />}
    {!state.initialized ? <div className={styles.loading}><Spin size="small" />{t('codingAgent.loading')}</div> : !state.connected ? <CodingAgentConnection api={api} settings={state.settings?.value} onConnected={state.accept} onSave={state.saveSettings} onError={state.setError} /> : <div className={styles.body}>
      <nav className={styles.sidebar}>{sessionList()}</nav>
      <main className={styles.conversation}>
        <div className={styles['conversation-header']}><div><strong>{session?.title || t('codingAgent.untitled')}</strong><small>{session?.directory || t('codingAgent.nativeHistory')}</small></div><div className={styles.actions}>{session && <><Button type="text" aria-label={t('codingAgent.details')} icon={<PanelRight size={17} />} onClick={() => { setDetailTab('queue'); setDetails((v) => !v) }} /><Dropdown trigger={['click']} classNames={{ root: contextActionMenuPopupClassName }} menu={{ items: [{ key: 'resume', label: t('codingAgent.resume') }, { key: 'rename', label: t('codingAgent.rename') }, { key: 'properties', label: t('codingAgent.properties') }, { key: 'fork', label: t('codingAgent.fork') }, { key: state.archived ? 'unarchive' : 'archive', label: t(state.archived ? 'codingAgent.unarchive' : 'codingAgent.archive') }, { key: 'delete', label: t('codingAgent.delete'), danger: true }], onClick: ({ key }) => { if (key === 'rename') openRename(session); else if (key === 'properties') openProperties(session); else if (key === 'resume' || key === 'archive' || key === 'delete') guarded(key); else void command(key as CodingAgentAction).catch(() => undefined) } }}><Button type="text" aria-label={t('codingAgent.details')} icon={<MoreHorizontal size={18} />} /></Dropdown></>}</div></div>
        <CodingAgentFailureNotice failure={session?.failure} status={session?.status} />
        <CodingAgentTimeline api={api} scope={scope} session={state.selected} key={`timeline:${scope.generation}:${state.selected}`} history={state.history} reading={state.reading} older={state.older} activeTurn={session?.turn_id} running={!!running} status={session?.status} failedTurn={session?.failure?.turn_id} processViews={state.presentation.processViews} />
        {state.snapshot.interactions.filter((i) => i.session_id === state.selected).map((i) => <CodingAgentInteraction key={`${scope.generation}:${i.id}`} value={i} answer={(decision, fields) => api.answer(scope, i.id, decision, fields)} onError={state.setError} />)}
        {session && !session.loaded && <div className={styles.resume}><span>{t('codingAgent.nativeHistory')}</span><Button onClick={() => guarded('resume')}>{t('codingAgent.resume')}</Button></div>}
        {session ? <CodingAgentComposer api={api} scope={scope} sessionId={session.id} directory={session.directory} key={`composer:${scope.generation}:${session.id}`} models={state.models} settings={{ model: session.model, ...session.execution_settings }} context={configuration.data} usage={state.usage ?? session.usage} compacting={session.compacting} goal={session.goal} goalCapability={scope.capabilities.goal} retry={state.refresh} fullAccessEnabled={fullAccessEnabled} openDetails={(tab) => { setDetailTab(tab); setDetails(true) }} running={!!running} loaded={session.loaded && session.input_allowed !== false && !state.snapshot.closing} busy={state.busy} turnId={session.turn_id} planAvailable={scope.capabilities.plan?.available ?? false} drafts={state.presentation.drafts} draftKey={`${scope.source_id}:${session.id}`} send={command} upload={(file) => api.upload(scope, file)} onError={state.setError} /> : <div className={styles.resume}><Button type="primary" icon={<Plus size={15} />} onClick={() => setCreate(true)}>{t('codingAgent.newSession')}</Button></div>}
      </main>
      {session && <Drawer open={details} onClose={() => setDetails(false)} title={t('codingAgent.details')} size={340} destroyOnHidden><CodingAgentDetails initialTab={detailTab} version={state.revision} key={`${scope.generation}:${session.id}:${detailTab}`} api={api} scope={scope} session={session} usage={state.usage ?? session.usage} command={command} onError={state.setError} /></Drawer>}
    </div>}
    {settingsOpen && state.settings && <CodingAgentSettingsDialog key={`${scope.generation}:${session?.id ?? ''}`} saved={state.settings.value} connection={scope} context={configuration.data} contextError={configuration.error} loading={configuration.loading} retry={configuration.refresh} session={session} busy={state.busy} save={state.saveSettings} apply={async (options) => { await command('settings', { options }) }} close={() => setSettingsOpen(false)} />}
    <Drawer open={listOpen} onClose={() => setListOpen(false)} placement="left" title={t('codingAgent.history')} styles={{ body: { padding: 0 } }} destroyOnHidden>{listOpen && sessionList()}</Drawer>
    <Modal rootClassName={modalSurfaceStyles.root} open={create} title={t('codingAgent.newSession')} onCancel={() => setCreate(false)} onOk={start} confirmLoading={state.busy} okButtonProps={{ disabled: !directory.trim() }} destroyOnHidden><label className={styles.field}>{t('codingAgent.directory')}<Input value={directory} onChange={(e) => setDirectory(e.target.value)} suffix={<Button type="text" aria-label={t('codingAgent.chooseDirectory')} icon={<FolderOpen size={15} />} onClick={() => { void getTermousBridge()?.files?.pickDirectory().then((paths) => { if (paths[0]) setDirectory(paths[0]) }).catch((e: Error) => state.setError(e.message)) }} />} /></label><SelectControl className={styles.recent} aria-label={t('codingAgent.recentDirectories')} placeholder={t('codingAgent.recentDirectories')} value={undefined} options={state.settings?.value.recent_directories.map((d) => ({ value: d, label: d })) ?? []} onChange={setDirectory} /></Modal>
    {rename && renameCurrent && <CodingAgentSessionRenameDialog key={`${rename.scope.generation}:${rename.session.id}`} title={rename.session.title} busy={state.busy}
      save={title => state.command('rename', { title }, rename.session.id)} close={() => setRename(value => value === rename ? undefined : value)} />}
    {state.properties && <CodingAgentSessionPropertiesDialog {...state.properties} connection={scope} />}
  </section>
}
