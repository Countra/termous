import { useEffect, useState } from 'react'
import { Alert, Input, Modal, Select, Switch } from 'antd'
import { useTranslation } from 'react-i18next'
import type { ForwardingProfile, ForwardingSource } from '@termous/remote-protocol/forwarding'
import type { RemoteClient } from '#entities/remote-control'
import { ForwardEditorFields, ForwardModeSelector } from '#features/forwards'
import { remoteErrorText, type RemoteCopy } from '#features/remote-control'
import { forwardDraft, forwardingMode, forwardingPage, profileRef, type ForwardingAction } from '../model/forwarding'
import styles from './RemoteForwarding.module.scss'

export type ForwardingEditorTarget = { kind: 'create' | 'temporary' } | { kind: 'edit'; profile: ForwardingProfile }

export function RemoteForwardingEditor({ client, target, copy, disabled, busy, operationMessage, onClose, run }: {
  client: RemoteClient
  target: ForwardingEditorTarget
  copy: RemoteCopy
  disabled: boolean
  busy: boolean
  operationMessage?: string
  onClose(): void
  run(action: ForwardingAction): Promise<boolean>
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(() => forwardDraft(target.kind === 'edit' ? target.profile.config : undefined))
  const [sources, setSources] = useState<ForwardingSource[]>()
  const [error, setError] = useState<unknown>()
  const mode = forwardingMode(draft.mode)
  const temporary = target.kind === 'temporary'
  useEffect(() => {
    if (disabled) return
    let active = true
    async function load() {
      try {
        const items: ForwardingSource[] = []
        let offset = 0
        while (active) {
          const page = await forwardingPage(client, 'sources', offset)
          items.push(...page.sources)
          if (page.nextOffset <= offset) break
          offset = page.nextOffset
        }
        if (active) {
          setSources(items)
          setError(undefined)
          if (items.length === 1) setDraft(previous => ({ ...previous, sshProfileId: previous.sshProfileId || items[0].id }))
        }
      } catch (reason) { if (active) setError(reason) }
    }
    void load()
    return () => { active = false }
  }, [client, disabled])

  const valid = sources?.some(source => source.id === draft.sshProfileId)
    && (temporary || Boolean(draft.name.trim()))
    && validPort(draft.bindPort)
    && (mode === 'dynamic' || Boolean(draft.targetHost.trim()) && validPort(draft.targetPort))
  const submit = async () => {
    if (!valid || busy || disabled) return
    const config = {
      ...draft, bindPort: draft.bindPort ?? 0,
      targetHost: mode === 'dynamic' ? '' : draft.targetHost,
      targetPort: mode === 'dynamic' ? 0 : draft.targetPort ?? 0,
      autoStart: temporary ? false : draft.autoStart,
    }
    const saved = target.kind === 'edit'
      ? await run({ case: 'update', value: { profile: profileRef(target.profile), config } })
      : await run({ case: temporary ? 'startTemporary' : 'create', value: config })
    if (saved) onClose()
  }
  return <Modal open centered title={target.kind === 'edit' ? t('forwards.editProfile') : temporary ? t('forwards.remoteWorkbench.newTemporary') : t('forwards.newProfile')}
    onCancel={onClose} closable={!busy} mask={{ closable: !busy }} keyboard={!busy} cancelButtonProps={{ disabled: busy }}
    cancelText={copy.cancel} okText={temporary ? t('forwards.start') : t(target.kind === 'edit' ? 'app.save' : 'app.create')} onOk={() => void submit()}
    confirmLoading={busy} okButtonProps={{ disabled: disabled || !valid }}>
    <div className={styles.editor}>
      {temporary && <p>{t('forwards.remoteWorkbench.temporaryHint')}</p>}
      <label><span>{t('forwards.remoteWorkbench.source')}</span>
        <Select aria-label={t('forwards.remoteWorkbench.source')} value={draft.sshProfileId || undefined}
          disabled={disabled || busy} loading={!sources && !error} showSearch={{ optionFilterProp: 'label' }}
          notFoundContent={t('forwards.remoteWorkbench.noSources')}
          options={sources?.map(source => ({ value: source.id, label: `${source.hostName} · ${source.name}` }))}
          onChange={sshProfileId => setDraft(value => ({ ...value, sshProfileId }))} />
      </label>
      <label><span>{t('forwards.name')}</span><Input value={draft.name} maxLength={80} disabled={disabled || busy} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label><span>{t('forwards.description')}</span><Input.TextArea value={draft.description} maxLength={1024} autoSize={{ minRows: 1, maxRows: 4 }}
        disabled={disabled || busy} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
      <ForwardModeSelector compact value={mode} disabled={disabled || busy} onChange={mode => setDraft({ ...draft, mode })} />
      <ForwardEditorFields compact idPrefix="remote-forward" mode={mode} disabled={disabled || busy}
        labels={mode === 'remote'
          ? { listen: t('forwards.remoteWorkbench.remoteListen'), bindHost: t('forwards.remoteWorkbench.requestedBind'), target: t('forwards.remoteWorkbench.controlledTarget') }
          : { listen: t('forwards.remoteWorkbench.controlledListen'), bindHost: t('forwards.remoteWorkbench.requestedBind'), bindPort: t('forwards.remoteWorkbench.listenPort') }}
        bind_host={draft.bindHost} bind_port={draft.bindPort} target_host={draft.targetHost} target_port={draft.targetPort}
        onChange={patch => setDraft(value => ({
          ...value, bindHost: patch.bind_host ?? value.bindHost, targetHost: patch.target_host ?? value.targetHost,
          bindPort: patch.bind_port === undefined ? value.bindPort : patch.bind_port,
          targetPort: patch.target_port === undefined ? value.targetPort : patch.target_port,
        }))} />
      {mode === 'remote' && <p>{t('forwards.remoteWorkbench.remoteBindHint')}</p>}
      {!temporary && <label className={styles.toggle}><span>{t('forwards.autoStart')}</span>
        <Switch aria-label={t('forwards.autoStart')} checked={draft.autoStart} disabled={disabled || busy}
          onChange={autoStart => setDraft({ ...draft, autoStart })} /></label>}
      {error instanceof Error && <Alert type="error" title={remoteErrorText(copy, error)} />}
      {operationMessage && <Alert type="info" title={operationMessage} />}
    </div>
  </Modal>
}

function validPort(value: number | null) {
  return value !== null && Number.isInteger(value) && value >= 1 && value <= 65535
}
