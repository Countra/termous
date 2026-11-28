import { useEffect, useId, useState } from 'react'
import { Button, Input, Switch } from 'antd'
import { Cable, Info, Network, Play, Route, Server } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ForwardingProfile, ForwardingSource } from '@termous/remote-protocol/forwarding'
import type { RemoteClient } from '#entities/remote-control'
import { ForwardEditorFields, ForwardModeSelector } from '#features/forwards'
import { RemoteFeedback, remoteErrorText, type RemoteCopy } from '#features/remote-control'
import { SelectControl } from '#shared/ui'
import { forwardDraft, forwardingMode, forwardingPage, profileRef, type ForwardingAction } from '../model/forwarding'
import { RemoteForwardingPanel } from './RemoteForwardingPanel'
import styles from './RemoteForwardingPanel.module.scss'

export type ForwardingEditorTarget = { kind: 'create' | 'temporary' } | { kind: 'edit'; profile: ForwardingProfile }

export function RemoteForwardingEditor({ client, target, copy, disabled, busy, operationMessage, onDismissPending, onClose, run }: {
  client: RemoteClient
  target: ForwardingEditorTarget
  copy: RemoteCopy
  disabled: boolean
  busy: boolean
  operationMessage?: string
  onDismissPending?(): void
  onClose(): void
  run(action: ForwardingAction): Promise<boolean>
}) {
  const { t } = useTranslation()
  const formId = useId()
  const [draft, setDraft] = useState(() => forwardDraft(target.kind === 'edit' ? target.profile.config : undefined))
  const [sources, setSources] = useState<ForwardingSource[]>()
  const [error, setError] = useState<unknown>()
  const mode = forwardingMode(draft.mode)
  const temporary = target.kind === 'temporary'
  const title = t(target.kind === 'edit' ? 'forwards.editProfile' : temporary ? 'forwards.remoteWorkbench.newTemporary' : 'forwards.newProfile')
  const working = disabled || busy
  const controlledListen = t('forwards.remoteWorkbench.controlledListen')
  const sshListen = t('forwards.remoteWorkbench.remoteListen')
  const controlledTarget = t('forwards.remoteWorkbench.controlledTarget')
  const dynamicHint = t('forwards.remoteWorkbench.dynamicHint')
  const modeHints = {
    local: `${controlledListen} → ${t('forwards.route.remoteTarget')}`,
    remote: `${sshListen} → ${controlledTarget}`,
    dynamic: dynamicHint,
  }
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
          if (!page.nextOffset) break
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
    await run(target.kind === 'edit'
      ? { case: 'update', value: { profile: profileRef(target.profile), config } }
      : { case: temporary ? 'startTemporary' : 'create', value: config })
  }

  return <RemoteForwardingPanel title={title} icon={Route} closeLabel={copy.close} busy={busy} onClose={onClose}
    footer={<div className={styles['editor-actions']}>
      <Button disabled={busy} onClick={onClose}>{copy.cancel}</Button>
      <Button type="primary" htmlType="submit" form={formId} loading={busy} disabled={disabled || !valid}
        icon={temporary ? <Play size={15} aria-hidden="true" /> : undefined}>
        {temporary ? t('forwards.start') : t(target.kind === 'edit' ? 'app.save' : 'app.create')}
      </Button>
    </div>}>
    <form id={formId} className={styles.editor} onSubmit={event => { event.preventDefault(); void submit() }}>
      {temporary && <p className={styles['editor-hint']}><Info size={15} aria-hidden="true" />{t('forwards.remoteWorkbench.temporaryHint')}</p>}
      {operationMessage && <RemoteFeedback tone={onDismissPending ? 'info' : 'warning'} message={operationMessage} onClose={onDismissPending} closeLabel={copy.close} />}
      <section className={styles['editor-section']}>
        <h3><Server size={15} aria-hidden="true" />{t('forwards.basicInfo')}</h3>
        <div className={styles['basic-fields']}>
          <label className={styles.field}><span>{t('forwards.remoteWorkbench.source')}</span>
            <SelectControl aria-label={t('forwards.remoteWorkbench.source')} value={draft.sshProfileId || undefined}
              disabled={working} loading={!sources && !error} showSearch={{ optionFilterProp: 'label' }}
              placeholder={t('forwards.validation.sshProfile')} notFoundContent={t('forwards.remoteWorkbench.noSources')}
              options={sources?.map(source => ({ value: source.id, label: `${source.hostName} · ${source.name}` }))}
              onChange={sshProfileId => setDraft(value => ({ ...value, sshProfileId }))} />
          </label>
          <label className={styles.field}><span>{t('forwards.name')}</span>
            <Input value={draft.name} maxLength={80} placeholder={t('forwards.namePlaceholder')} disabled={working}
              onChange={event => setDraft({ ...draft, name: event.target.value })} />
          </label>
        </div>
        {Boolean(error) && <RemoteFeedback message={remoteErrorText(copy, error)} />}
        {sources?.length === 0 && <p>{t('forwards.remoteWorkbench.noSources')}</p>}
      </section>
      <section className={styles['editor-section']}>
        <h3><Network size={15} aria-hidden="true" />{t('forwards.mode')}</h3>
        <ForwardModeSelector compact ariaLabel={t('forwards.mode')} value={mode} disabled={working}
          tooltipForMode={option => modeHints[option]} onChange={mode => setDraft({ ...draft, mode })} />
      </section>
      <section className={styles['editor-section']}>
        <h3><Cable size={15} aria-hidden="true" />{t('forwards.endpointSettings')}</h3>
        <ForwardEditorFields compact idPrefix={formId} mode={mode} disabled={working}
          labels={mode === 'remote'
            ? { listen: sshListen, bindHost: t('forwards.remoteWorkbench.requestedBind'), target: controlledTarget }
            : { listen: controlledListen, bindHost: t('forwards.remoteWorkbench.requestedBind'), bindPort: t('forwards.remoteWorkbench.listenPort'), dynamicHint }}
          bind_host={draft.bindHost} bind_port={draft.bindPort} target_host={draft.targetHost} target_port={draft.targetPort}
          onChange={patch => setDraft(value => ({
            ...value, bindHost: patch.bind_host ?? value.bindHost, targetHost: patch.target_host ?? value.targetHost,
            bindPort: patch.bind_port === undefined ? value.bindPort : patch.bind_port,
            targetPort: patch.target_port === undefined ? value.targetPort : patch.target_port,
          }))} />
        {mode === 'remote' && <p>{t('forwards.remoteWorkbench.remoteBindHint')}</p>}
      </section>
      <section className={styles['editor-section']}>
        <label className={styles.field}><span>{t('forwards.description')}</span>
          <Input.TextArea value={draft.description} maxLength={1024} autoSize={{ minRows: 1, maxRows: 4 }}
            disabled={working} onChange={event => setDraft({ ...draft, description: event.target.value })} />
        </label>
        {!temporary && <div className={styles.toggle}><span>{t('forwards.autoStart')}</span>
          <Switch aria-label={t('forwards.autoStart')} checked={draft.autoStart} disabled={working}
            onChange={autoStart => setDraft({ ...draft, autoStart })} /></div>}
      </section>
    </form>
  </RemoteForwardingPanel>
}

function validPort(value: number | null) {
  return value !== null && Number.isInteger(value) && value >= 1 && value <= 65535
}
