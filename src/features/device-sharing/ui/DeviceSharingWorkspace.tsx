import { Button, Spin, Tabs, Tooltip } from 'antd'
import { ArrowDownToLine, Inbox, Plus, RefreshCw, Send, Share2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeviceShareConnectionStatus, DeviceShareItem, DeviceSharingBridge } from '#common/contracts'
import { ConfirmDialog, FeedbackMessage } from '#shared/ui'
import { shareError, shareItemKey } from '../model/presentation'
import { shareResult, useDeviceShares } from '../model/useDeviceShares'
import { ShareEditor } from './ShareEditor'
import { ShareCatalog, type CatalogTab, type ShareManageAction } from './ShareCatalog'
import { ShareConnections } from './ShareConnections'
import { ShareTransferList } from './ShareTransferList'
import styles from './DeviceSharing.module.scss'

interface Props {
  bridge: DeviceSharingBridge
  generation: string
  status?: DeviceShareConnectionStatus
  initialTab?: Tab
}

type Tab = CatalogTab | 'transfers'
type Editor = 'new' | DeviceShareItem

export function DeviceSharingWorkspace({ bridge, generation, status, initialTab = 'received' }: Props) {
  const { t } = useTranslation()
  const { view, catalog, error, directoryError, refreshing, refresh, synchronize, applyPublication } = useDeviceShares(bridge, generation)
  const [tab, setTab] = useState<Tab>(initialTab)
  const [selected, setSelected] = useState<Partial<Record<CatalogTab, string>>>({})
  const [editor, setEditor] = useState<Editor>()
  const [revoke, setRevoke] = useState<DeviceShareItem>()
  const [revoking, setRevoking] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; description: string }>()
  const active = useRef(false)
  const revokePending = useRef(false)

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  function saved(item: DeviceShareItem) {
    const message = editor === 'new' ? item.state === 'preparing' ? 'deviceSharing.preparing' : 'deviceSharing.published'
      : 'deviceSharing.shareUpdated'
    applyPublication(item)
    setFeedback({ type: 'success', description: t(message) })
    setEditor(undefined)
    setTab('published')
    setSelected(current => ({ ...current, published: shareItemKey(item) }))
    void synchronize()
  }

  async function stopSharing() {
    if (!revoke || revokePending.current) return
    revokePending.current = true
    setRevoking(true)
    const response = await shareResult(() => bridge.revoke(generation, revoke.id), { uncertainOnDisconnect: true })
    revokePending.current = false
    if (!active.current) return
    setRevoking(false)
    setRevoke(undefined)
    const description = response.ok ? t('deviceSharing.revoked') : response.uncertain ? t('deviceSharing.resultUnknown') : shareError(t, response.code)
    setFeedback({ type: response.ok ? 'success' : 'error', description })
    void synchronize()
  }

  const viewError = error ?? (!view?.available ? view?.error_code : undefined)
  const workspaceError = error ?? (tab === 'transfers' ? undefined : directoryError ?? view?.error_code)
  const notice = feedback && <FeedbackMessage type={feedback.type}
    title={feedback.type === 'success' ? feedback.description : t('deviceSharing.operationFailed')}
    description={feedback.type === 'error' ? feedback.description : undefined} duration={5} onClose={() => setFeedback(undefined)} />

  if (!view && refreshing) return <div className={styles['empty-state']} role="status"><Spin size="small" />{t('deviceSharing.loading')}</div>
  if (!view?.available) return <div className={styles['empty-state']}>
    <Share2 size={26} />
    <p>{shareError(t, viewError)}</p>
    <Button loading={refreshing} onClick={() => void refresh()}>{t('deviceSharing.retry')}</Button>
  </div>
  function downloadChanged(started: boolean) {
    void synchronize()
    if (started) setTab('transfers')
  }

  function manage(action: ShareManageAction, item: DeviceShareItem) {
    if (action === 'revoke') setRevoke(item)
    else setEditor(item)
  }

  return <>
    {workspaceError && <div className={styles.notice} role="status">
      {shareError(t, workspaceError)}
    </div>}
    <Tabs className={styles.tabs} activeKey={tab} destroyOnHidden animated={false} tabBarGutter={16}
      onChange={value => { if (value === 'received' || value === 'published' || value === 'transfers') setTab(value) }}
      tabBarExtraContent={<div className={styles['toolbar-actions']}>
        <ShareConnections status={status} />
        <Tooltip title={t('deviceSharing.refresh')}>
          <Button type="text" icon={<RefreshCw size={16} />} aria-label={t('deviceSharing.refresh')} loading={refreshing}
            onClick={() => void (tab === 'transfers' ? synchronize() : refresh())} />
        </Tooltip>
        {tab !== 'transfers' && <Button type="primary" icon={<Plus size={16} />} aria-label={t('deviceSharing.newShare')}
          onClick={() => { setFeedback(undefined); setEditor('new') }}><span className={styles['new-label']}>{t('deviceSharing.newShare')}</span></Button>}
      </div>}
      items={[
        ...(['received', 'published'] as const).map(key => ({
          key, icon: key === 'received' ? <Inbox size={15} aria-hidden="true" /> : <Send size={15} aria-hidden="true" />,
          label: t(key === 'received' ? 'deviceSharing.receivedTab' : 'deviceSharing.publishedTab'),
          children: <ShareCatalog tab={key} view={view} bridge={bridge} generation={generation} selected={selected[key]}
            syncing={catalog?.sources.some(source => source.state === 'syncing' || source.state === 'retrying')}
            onSelect={value => setSelected(current => ({ ...current, [key]: value }))}
            onCreate={() => setEditor('new')} onManage={manage} onDownload={downloadChanged} onRefresh={() => void refresh()} />,
        })),
        { key: 'transfers', icon: <ArrowDownToLine size={15} aria-hidden="true" />, label: t('deviceSharing.transfers'), children:
          <ShareTransferList bridge={bridge} generation={generation} tasks={view.tasks ?? []} peers={view.peers ?? []}
            estimatesAvailable={!error} changed={synchronize} /> },
      ]} />
    {editor && <ShareEditor bridge={bridge} generation={generation} peers={view.peers ?? []}
      item={editor === 'new' ? undefined : editor} close={() => setEditor(undefined)} saved={saved} />}
    <ConfirmDialog open={!!revoke} title={t('deviceSharing.revokeTitle')} description={t('deviceSharing.revokeHint', { name: revoke?.title })}
      danger confirmLabel={t('deviceSharing.revoke')} confirmLoading={revoking} onCancel={() => setRevoke(undefined)} onConfirm={() => void stopSharing()} />
    {notice}
  </>
}
