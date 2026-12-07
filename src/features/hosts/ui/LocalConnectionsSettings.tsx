import { Alert, Button } from 'antd'
import { Computer, Radar } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HostAsset } from '#entities/host-asset'
import { useSettingsEditor } from '#entities/settings'
import type { HostAccessProfileEditorIntent, HostAccessWorkspaceGateway } from '#features/host-access'
import { CreateSSHCredentialDialog, type SSHCredentialCreationGateway } from '#features/vault'
import type { LocalConnectionsGateway, LocalServiceCandidate } from '../model/localConnections'
import type { HostManagementData } from '../model/types'
import { useHostAccessWorkspaceController } from '../model/useHostAccessWorkspaceController'
import { useHostCredentialCreation } from '../model/useHostCredentialCreation'
import { useLocalServiceDiscovery } from '../model/useLocalServiceDiscovery'
import { HostAccessProfileDialogs } from './HostAccessProfileDialogs'
import { HostAccessProfileEditor } from './HostAccessProfileEditor'
import { HostProfileCatalog } from './HostProfileCatalog'
import { LocalConnectionAddMenu } from './LocalConnectionAddMenu'
import { LocalServiceSuggestions } from './LocalServiceSuggestions'
import styles from './LocalConnectionsSettings.module.scss'

type CreateIntent = Extract<HostAccessProfileEditorIntent, { mode: 'create' }>

interface Props {
  gateway: LocalConnectionsGateway
  access: HostAccessWorkspaceGateway
  credentialCreationGateway: SSHCredentialCreationGateway
  data: HostManagementData
  getHostIconUrl(id: string): string
  refreshCatalog(signal: AbortSignal): Promise<void>
  disabled: boolean
}

export function LocalConnectionsSettings({ gateway, access, credentialCreationGateway, data, getHostIconUrl, refreshCatalog, disabled }: Props) {
  const { t } = useTranslation()
  const servicesTitleId = useId()
  const savedTitleId = useId()
  const [host, setHost] = useState<HostAsset>()
  const [bindingReady, setBindingReady] = useState(false)
  const [bindingError, setBindingError] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState<string>()
  const [intent, setIntent] = useState<CreateIntent>()
  const [credentialBusy, setCredentialBusy] = useState(false)
  const lifetime = useRef<AbortController | null>(null)
  const pendingRef = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const focusTarget = useRef<string | null>(null)
  const credentials = useHostCredentialCreation(setCredentialBusy)
  const controller = useHostAccessWorkspaceController({ hostId: host?.id ?? '', fallbackHost: host, gateway: access,
    t, initialView: 'access', profilesOnly: true })
  const { catalog, deleteTarget, editor, requestEditor, reload } = controller
  const discovery = useLocalServiceDiscovery(gateway, bindingError || controller.error || !bindingReady
    ? undefined : host ? catalog ?? undefined : null)

  const loadHost = useCallback(async (signal: AbortSignal) => {
    setBindingError(false)
    try {
      const state = await gateway.localConnections(signal)
      if (signal.aborted) return
      setHost(state.host)
      setBindingReady(true)
    } catch {
      if (!signal.aborted) setBindingError(true)
    }
  }, [gateway])

  useEffect(() => {
    const scope = new AbortController()
    lifetime.current = scope
    setHost(undefined)
    setBindingReady(false)
    setPending(undefined)
    setIntent(undefined)
    void loadHost(scope.signal)
    return () => { scope.abort(); pendingRef.current = false }
  }, [loadHost])

  useEffect(() => {
    if (!intent || !catalog || controller.error) return
    requestEditor(intent)
    setIntent(undefined)
  }, [catalog, controller.error, intent, requestEditor])

  const busy = disabled || Boolean(pending || controller.operationBusy || credentialBusy)
  const checkingCatalog = Boolean(host && (!catalog || controller.refreshing || controller.error))
  const showingList = !editor && !intent

  useEffect(() => {
    if (!host || busy || !showingList) return
    const refresh = () => { void reload() }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [busy, host, reload, showingList])

  useLayoutEffect(() => {
    if (editor?.mode === 'edit') focusTarget.current = editor.profileId
    if (deleteTarget) {
      focusTarget.current = deleteTarget.profileId
      return
    }
    if (!showingList || busy || (checkingCatalog && !controller.error) || focusTarget.current === null) return
    const targetId = focusTarget.current
    focusTarget.current = null
    const selected = [...(list.current?.querySelectorAll<HTMLButtonElement>('[data-profile-edit]') ?? [])]
      .find(button => button.dataset.profileEdit === targetId && !button.disabled)
    const target = selected ?? list.current?.querySelector<HTMLButtonElement>('[data-add-connection]')
    target?.focus()
  }, [busy, checkingCatalog, controller.error, deleteTarget, editor, showingList])

  useSettingsEditor({
    dirty: controller.profileDirty,
    busy: Boolean(pending || controller.operationBusy || credentialBusy),
    invalid: false,
    save: () => void controller.saveProfile(),
    reset: controller.discardProfile,
  })

  async function operate(key: string, action: (signal: AbortSignal) => Promise<void>) {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || pendingRef.current) return
    pendingRef.current = true
    setPending(key)
    setActionError('')
    setNotice('')
    try {
      await action(signal)
    } catch (error) {
      if (!signal.aborted) setActionError(error instanceof Error ? error.message : t('app.error'))
    } finally {
      if (!signal.aborted) {
        pendingRef.current = false
        setPending(undefined)
      }
    }
  }

  async function refreshProjection(signal: AbortSignal) {
    try {
      await refreshCatalog(signal)
    } catch {
      if (!signal.aborted) setActionError(t('localConnections.refreshFailed'))
    }
  }

  function begin(next: CreateIntent) {
    focusTarget.current = ''
    setActionError('')
    setNotice('')
    if (catalog) {
      requestEditor(next)
      return
    }
    void operate('host', async signal => {
      const result = await gateway.ensureLocalHost(signal)
      if (signal.aborted) return
      if (!result.host) throw new Error(t('localConnections.loadFailed'))
      setHost(result.host)
      setIntent(next)
      await refreshProjection(signal)
    })
  }

  function selectCandidate(candidate: LocalServiceCandidate, configure: boolean) {
    if (configure || candidate.protocol === 'ssh') {
      begin(candidate.protocol === 'ssh' ? { kind: 'ssh', mode: 'create', endpoint: candidate }
        : { kind: 'remote_desktop', protocol: candidate.protocol, mode: 'create', endpoint: candidate })
      return
    }
    void operate(candidate.id, async signal => {
      const result = await gateway.quickAddLocalConnection(candidate.id, signal)
      if (signal.aborted) return
      focusTarget.current = result.profile_id
      setNotice(t(result.created ? 'localConnections.added' : 'localConnections.alreadyConfigured'))
      if (host?.id === result.host_id) await reload()
      else await loadHost(signal)
      if (!signal.aborted) await refreshProjection(signal)
    })
  }

  const showLoading = (!bindingReady && !bindingError) || Boolean(host && !catalog && !controller.error)
  const hasProfiles = Boolean(catalog && (catalog.ssh.length || catalog.remote_desktops.length || catalog.files.length))
  const hasSuggestions = discovery.candidates.length > 0

  const loadError = bindingError || controller.error
  const areaError = loadError ? t('localConnections.loadFailed') : actionError || controller.mutationError
  const preparingEditor = pending === 'host' || Boolean(intent && !loadError)

  return <div className={styles.workspace}>
    <div className={styles.content} inert={Boolean(credentials.dialog)}>
      {areaError && (!editor || loadError) && <Alert className={styles.error} type="error" showIcon title={areaError}
        action={loadError ? <Button size="small" disabled={busy} onClick={() => {
          const signal = lifetime.current?.signal
          if (bindingError && signal) void loadHost(signal)
          else void reload()
        }}>{t('app.retry')}</Button> : undefined} />}
      {editor ? <HostAccessProfileEditor controller={controller} data={data} busy={busy} embedded
        getHostIconUrl={getHostIconUrl} onCreateSSHCredential={credentials.request} />
        : <div ref={list} className={styles.overview}>
            <header className={styles.toolbar}>
              <h3 id={hasSuggestions ? servicesTitleId : savedTitleId} className={styles['section-title']}>
                {t(hasSuggestions ? 'localConnections.services' : 'localConnections.saved')}
              </h3>
              <div className={styles.actions}>
                <Button icon={<Radar size={15} />} loading={discovery.detecting} disabled={busy}
                  onClick={() => { setNotice(''); void discovery.detect(true) }}>{t('localConnections.detect')}</Button>
                <LocalConnectionAddMenu disabled={busy || !bindingReady || checkingCatalog} loading={preparingEditor}
                  onChoose={next => {
                    const rdp = next.kind === 'remote_desktop' && !discovery.failed &&
                      discovery.observed?.find(candidate => candidate.protocol === 'rdp')
                    begin(rdp ? { kind: 'remote_desktop', mode: 'create', protocol: 'rdp', endpoint: rdp } : next)
                  }} />
              </div>
            </header>
            {(notice || discovery.failed || (discovery.explicit && !discovery.detecting && !discovery.candidates.length && !checkingCatalog && bindingReady))
              && <p className={styles.feedback} role={discovery.failed ? 'alert' : 'status'}>
                {notice || t(discovery.failed ? 'localConnections.detectFailed' : 'localConnections.noServices')}
              </p>}
            {hasSuggestions && <LocalServiceSuggestions titleId={servicesTitleId} candidates={discovery.candidates} detecting={discovery.detecting} pending={pending}
              disabled={busy || !bindingReady || checkingCatalog} onSelect={selectCandidate} />}
            <section className={styles.saved} aria-labelledby={savedTitleId}>
              {hasSuggestions && <h3 id={savedTitleId} className={styles['section-title']}>{t('localConnections.saved')}</h3>}
              {showLoading || preparingEditor ? <p className={styles.loading} role="status">{t('localConnections.loading')}</p>
                : hasProfiles && catalog ? <HostProfileCatalog compact controller={controller} catalog={catalog} busy={busy || checkingCatalog} />
                  : !loadError && <div className={styles.empty}><Computer size={23} aria-hidden="true" /><span>{t('localConnections.empty')}</span></div>}
            </section>
          </div>}
    </div>
    <HostAccessProfileDialogs controller={controller} data={data} />
    {credentials.dialog && <CreateSSHCredentialDialog open={credentials.dialog.open} type={credentials.dialog.type}
      gateway={credentialCreationGateway} credentials={data.credentials} onSaved={credentials.applySaved}
      onClose={credentials.close} afterClose={credentials.finishClose} />}
  </div>
}
