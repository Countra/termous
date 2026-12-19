import { useEffect, useState, type ReactNode } from 'react'
import { Button, Grid, Modal, Popconfirm, Skeleton, Switch, Tabs } from 'antd'
import { Bot, FileCode2, Folder, Monitor, PanelsTopLeft, RotateCw, Route, Server, Settings2, ShieldCheck, Workflow } from 'lucide-react'
import type { RemotePolicy, RemotePolicyChange } from '#common/contracts'
import { DesktopPermissions } from './DesktopPermissions'
import { modalSurfaceStyles, termousPopconfirmProps, WorkspaceEmptyState } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import type { PolicyEditorChange, PolicyEditorState } from '../model/policyEditor'
import styles from './RemoteAccessDialog.module.scss'
import { HostDesktopSharing } from './HostDesktopSharing'
import { RemoteAccessHelp } from './RemoteAccessHelp'
import { RemoteAccessModeControl } from './RemoteAccessModeControl'
import { RemoteAccessFeedback } from './RemoteAccessFeedback'
import { RemoteCodingAccess } from './RemoteCodingAccess'
import { RemoteAgentAccessPanel, RemoteAutomationAccessPanel, RemoteDesktopAccessPanel, RemoteFolderAccessPanel, RemoteHostAccessPanel, RemoteSnippetAccessPanel } from './RemoteAccessPanels'
import { RemoteForwardingAccessPanel, RemoteHostConnectionsPanel } from './RemoteProfileAccessPanel'
import { useTranslation } from 'react-i18next'

interface Props {
  localHostId?: string
  focusDesktopAccess?: object
  hostDesktopAccesses?: ReactNode; copy: RemoteCopy; state: PolicyEditorState
  change(value: PolicyEditorChange): void
  onClose(): void; onRefresh(): void; onDirectory(write: boolean): void
}

export function RemoteAccessDialog({ hostDesktopAccesses, focusDesktopAccess, copy, localHostId, state, change, onClose, onRefresh, onDirectory }: Props) {
  const { t } = useTranslation()
  const screens = Grid.useBreakpoint()
  const [confirmation, setConfirmation] = useState<{ policy: RemotePolicy; change: RemotePolicyChange }>()
  const [activeTab, setActiveTab] = useState('hosts')
  const { view, pending, loading, blocked, picking, open } = state
  useEffect(() => {
    if (open && focusDesktopAccess) setActiveTab('host-desktop')
  }, [open, focusDesktopAccess])
  const policy = view?.policy
  const full = policy?.access_mode === 'full'
  const switchHint = full ? (policy?.enabled ? copy.fullActive : copy.fullSetup) : copy.customSetup
  const inactive = loading || blocked || !policy
  const busy = pending.size > 0 || picking
  const modePending = pending.has('enabled') || pending.has('mode')
  // 完全控制只能确认当前看到的策略。刷新、切换模式或写入其他权限后，旧确认立即失效。
  const confirming = open && !inactive && confirmation?.policy === policy ? confirmation?.change : undefined
  useEffect(() => {
    if (confirmation && !confirming) setConfirmation(undefined)
  }, [confirmation, confirming])
  const selected = (policy?.hosts ?? []).filter(h => h.terminal_file_access !== false).map(h => h.id)
  const selectedDesktops = (policy?.hosts ?? []).flatMap(h => (h.connections ?? []).filter(g => g.kind === 'desktop').map(g => g.id))
  const selectedExchanges = (policy?.hosts ?? []).flatMap(h => (h.connections ?? []).filter(g => g.kind === 'desktop_exchange').map(g => g.id))
  const fullHosts = (view?.hosts ?? []).filter(h => h.status !== 'unavailable').map(h => h.id)
  const fullDesktops = (view?.desktops ?? []).filter(d => d.status !== 'unavailable').map(d => d.id)
  const hosts = view?.hosts.map(host => host.id === localHostId ? { ...host, name: t('localConnections.title') } : host) ?? []
  const hostConnections = view?.host_connections?.map(profile => profile.host_id === localHostId
    ? { ...profile, host_name: t('localConnections.title') } : profile)
  const codingScope = view?.coding_scope
  const codingCount = full ? view?.coding_projects?.length : codingScope?.legacy || !codingScope?.device_version
    ? undefined : codingScope.device_ids.length ? codingScope.project_ids.length : 0
  const label = (icon: ReactNode, text: string, count?: number) => <span className={styles['tab-label']}>{icon}<span>{text}</span>{count !== undefined ? <span className={styles.count}>{count}</span> : null}</span>
  const modeChange = (value: RemotePolicyChange) => {
    if (inactive || modePending) return
    const enablesFull = value.kind === 'mode' && value.mode === 'full' && policy?.enabled || value.kind === 'enabled' && value.enabled && full
    if (enablesFull) setConfirmation({ policy, change: value })
    else change(value)
  }
  const confirmProps = {
    ...termousPopconfirmProps, title: copy.confirmFullTitle, description: copy.fullControlHint,
    okText: copy.confirmFull, cancelText: copy.cancel, onCancel: () => setConfirmation(undefined),
    onConfirm: () => { if (confirming) change(confirming); setConfirmation(undefined) },
  }
  return <Modal open={open} centered width={920} rootClassName={modalSurfaceStyles.root} className={styles.modal} destroyOnHidden closable={!busy} mask={{ closable: !busy }} keyboard={!busy} onCancel={onClose}
    title={<div className={styles.title}><span className={styles['title-icon']}><ShieldCheck size={21} aria-hidden="true" /></span><div><strong>{copy.configure}</strong><p>{copy.trustedScope}</p></div></div>}
    footer={null}>
    <RemoteAccessFeedback notice={state.notice} copy={copy} active={open} />
    <div className={styles.body}>
      {loading ? <div className={styles.loading} role="status" aria-label={copy.accessLoading}><Skeleton active paragraph={{ rows: 5 }} /></div> : !policy || !view ? <WorkspaceEmptyState icon={<Settings2 size={18} />} title={copy.accessReadFailed} action={<Button onClick={onRefresh}>{copy.refresh}</Button>} /> : <>
        <div className={styles['remote-control']}>
          <h3>{copy.hostSettings}
            <RemoteAccessHelp label={`${copy.hostSettings} · ${copy.permissionDetails}`}>{switchHint}</RemoteAccessHelp>
          </h3>
          {blocked && <Button type="text" size="small" icon={<RotateCw size={14} aria-hidden="true" />} onClick={onRefresh}>{copy.refresh}</Button>}
          <Popconfirm {...confirmProps} trigger={[]} open={confirming?.kind === 'enabled'}>
            <Switch checked={policy.enabled} disabled={inactive || modePending} loading={pending.has('enabled')}
              onChange={enabled => modeChange({ kind: 'enabled', enabled })} aria-label={copy.hostSettings} aria-description={switchHint} />
          </Popconfirm>
        </div>
        <Popconfirm {...confirmProps} trigger={[]} open={confirming?.kind === 'mode'}>
          <div className={styles['mode-control']}>
            <RemoteAccessModeControl mode={policy.access_mode ?? 'custom'} copy={copy} disabled={inactive || modePending}
              onChange={mode => modeChange({ kind: 'mode', mode })} />
          </div>
        </Popconfirm>
        <Tabs className={styles.tabs} tabPlacement={screens.md ? 'start' : 'top'} activeKey={activeTab} onChange={setActiveTab} animated={false} items={[
          { key: 'hosts', label: label(<Server size={16} aria-hidden="true" />, copy.hostConnections),
            children: hostConnections ? <RemoteHostConnectionsPanel copy={copy} sources={hostConnections} hosts={policy.hosts}
              full={full} disabled={inactive || pending.has('mode') || pending.has('enabled')} pending={pending} onChange={change} />
              : <RemoteHostAccessPanel copy={copy} hosts={hosts} selected={full ? fullHosts : selected} full={full} disabled={inactive || full} pending={pending} onChange={change} /> },
          { key: 'desktops', label: label(<PanelsTopLeft size={16} aria-hidden="true" />, copy.desktopAccess, full ? fullDesktops.length : selectedDesktops.length),
            children: <RemoteDesktopAccessPanel copy={copy} hosts={hosts} desktops={view.desktops} selected={full ? fullDesktops : selectedDesktops} full={full}
              exchanges={full ? view.desktops.filter(d => d.protocol === 'rdp' && d.status !== 'unavailable').map(d => d.id) : selectedExchanges} disabled={inactive || full} pending={pending} onChange={change} /> },
          ...(view.forwarding_sources ? [{ key: 'forwarding', label: label(<Route size={16} aria-hidden="true" />, t('forwards.title')),
            children: <RemoteForwardingAccessPanel copy={copy} sources={view.forwarding_sources} grants={policy.forwarding_grants ?? []}
              full={full} disabled={inactive || pending.has('mode') || pending.has('enabled')} pending={pending} onChange={change} /> }] : []),
          { key: 'host-desktop', label: label(<Monitor size={16} aria-hidden="true" />, copy.deviceDesktop), children: <>
            <HostDesktopSharing policy={full ? { ...policy, host_desktop: { observe: true, control: true, secure_capture: true, secure_control: true } } : policy}
              disabled={inactive || full || pending.has('host_desktop')} working={pending.has('host_desktop')}
              change={(observe, control, secure_capture, secure_control) => change({ kind: 'host_desktop', host_desktop: { observe, control, secure_capture, secure_control } })} />
            {open && activeTab === 'host-desktop' && <DesktopPermissions />}
            {hostDesktopAccesses}</> },
          ...(policy.automation_access !== undefined ? [{ key: 'automation', label: label(<Workflow size={16} aria-hidden="true" />, t('desktopWorkflow.remote.title')),
            children: <RemoteAutomationAccessPanel access={full ? 'manage' : policy.automation_access} full={full}
              disabled={inactive || full || pending.has('mode') || pending.has('enabled') || pending.has('automation')}
              onChange={automation_access => change({ kind: 'automation', automation_access })} /> }] : []),
          { key: 'folders', label: label(<Folder size={16} aria-hidden="true" />, copy.allowedFolders, policy.directories?.length ?? 0),
            children: <RemoteFolderAccessPanel copy={copy} directories={policy.directories ?? []} full={full} disabled={inactive} pending={pending} picking={picking}
              onDirectory={(write, id) => id ? change({ kind: 'directory_remove', directory_id: id }) : onDirectory(write)} /> },
          { key: 'agent', label: label(<Bot size={16} aria-hidden="true" />, copy.agent),
            children: <RemoteAgentAccessPanel copy={copy} enabled={full || policy.agent_enabled === true} disabled={inactive || full || pending.has('agent')} working={pending.has('agent')} onChange={enabled => change({ kind: 'agent', enabled })} /> },
          ...(policy.snippet_access !== undefined ? [{ key: 'snippets', label: label(<FileCode2 size={16} aria-hidden="true" />, t('snippets.title')),
            children: <RemoteSnippetAccessPanel access={full ? 'manage' : policy.snippet_access} full={full}
              disabled={inactive || full || pending.has('mode') || pending.has('enabled') || pending.has('snippets')}
              onChange={snippet_access => change({ kind: 'snippets', snippet_access })} /> }] : []),
          ...(codingScope ? [{ key: 'coding', label: label(<PanelsTopLeft size={16} aria-hidden="true" />, copy.coding, codingCount),
            children: <RemoteCodingAccess view={view} scope={codingScope} copy={copy}
              disabled={inactive || pending.has('mode') || pending.has('enabled') || pending.has('coding_scope')}
              pending={pending} reset={state.notice?.sequence} change={change} onRefresh={onRefresh} /> }] : []),
        ]} />
      </>}
    </div>
  </Modal>
}
