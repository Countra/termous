import { Alert, Button, Checkbox, Input, InputNumber, Modal, Segmented, Select, Switch } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Monitor, Play, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { hostDesktopTargetKey, type HostDesktopTarget } from '#common/contracts'
import { workflowError } from '../../model/messages'
import { isTargetAvailable, type WorkflowTarget } from '../../model/target'
import { WorkflowSourceSelect } from '../shared/WorkflowSourceSelect'
import type { WorkflowEnvironment, WorkflowLaunch } from '../../model/workspace/types'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { elementRunRequirements } from '../../model/elements/steps'
import { useElementSources } from '../../model/elements/useElementSources'
import styles from '../shared/WorkflowForms.module.scss'
import layout from './RunDialog.module.scss'
import { requiredWindows } from '../../model/windows'
import { WindowRunSelection } from './WindowRunSelection'
import type { RemoteWorkflow } from '../../api/remoteWorkflow'
import { MixedWindowSummary } from './MixedWindowSummary'

export function RunDialogView({ remote, launch, environment: { sessions, profiles, hostSources = [], hostSourceStatus, sessionStatus }, elementGateway, preferredWindows, onTargetChange, onChange, onSubmit, onClose }: {
  remote?: RemoteWorkflow; launch: WorkflowLaunch; environment: WorkflowEnvironment; onTargetChange: (target: WorkflowTarget) => void
  onChange: (patch: Partial<Pick<WorkflowLaunch, 'takeover' | 'keep' | 'parameters' | 'windowTargets'>>) => void; onSubmit: () => Promise<void>; onClose: () => void
  elementGateway?: WorkflowElementGateway
  preferredWindows?: Record<string, HostDesktopTarget>
}) {
  const { t } = useTranslation()
  const { target: selection, script, definition, debug, takeover, keep, parameters, busy, error } = launch
  const { mode, id: target } = selection
  const mixed = definition.schema_version >= 6
  const requirements = mixed ? { window: false, writes: false, conflictingStep: undefined } : elementRunRequirements(definition.steps)
  const scoped = definition.schema_version === 5
  const groups = useMemo(() => requiredWindows(definition), [definition])
  const windows = useElementSources(elementGateway, requirements.window || scoped, true)
  const sources = requirements.window ? windows.sources : hostSources.filter(source => !source.read_only && (!mixed || source.target.host.kind === 'screen'))
  const hostStatus = requirements.window ? (windows.loading ? 'loading' : windows.error ? 'failed' : 'ready') : hostSourceStatus
  const loading = mode === 'host' ? hostStatus === 'loading' : mode === 'session' && sessionStatus === 'loading'
  const available = scoped ? !windows.loading && !!groups.length && groups.every(({ step }) => {
    const target = launch.windowTargets?.find(window => window.scope_id === step.id)?.target
    return !!target && windows.sources.some(source => hostDesktopTargetKey(source.target) === hostDesktopTargetKey(target))
  }) : !(requirements.window && (windows.loading || requirements.conflictingStep)) &&
    isTargetAvailable(selection, sessions, profiles, sources) && (!mixed || selection.host?.host.kind === 'screen' && groups.every(({ step }) => step.window_rule))
  const unconfirmed = !!launch.request && !busy
  // 预检仅发送目标和版本。参数（含密码）只在用户确认启动时提交。
  const request = useMemo(() => remote && available ? {
    request_id: crypto.randomUUID(), script_id: script.id, version: script.revision, parameters: {}, debug,
    takeover: false, keep_connection: keep,
    ...(scoped ? { window_targets: launch.windowTargets } : mode === 'host' ? { target: selection.host }
      : mode === 'session' ? { session_id: target, connection_generation: selection.connectionGeneration } : { profile_id: target }),
  } : undefined, [remote, available, script, debug, keep, scoped, launch.windowTargets, mode, selection.host, target, selection.connectionGeneration])
  const [check, setCheck] = useState<{ id: string; result?: { name: string; protocol: string }; error?: unknown }>()
  const [retry, refresh] = useState(0)
  useEffect(() => {
    if (!remote || !request || launch.request) return
    const abort = new AbortController()
    setCheck(undefined)
    void remote.preflight(request, abort.signal).then(
      result => { if (!abort.signal.aborted) setCheck({ id: request.request_id, result }) },
      error => { if (!abort.signal.aborted) setCheck({ id: request.request_id, error }) },
    )
    return () => abort.abort()
  }, [remote, request, launch.request, retry])
  const current = check?.id === request?.request_id ? check : undefined
  const ready = available && (!remote || !!current?.result)
  const setTakeover = (takeover: boolean) => onChange({ takeover })
  const setKeep = (keep: boolean) => onChange({ keep })
  const setParameters = (parameters: WorkflowLaunch['parameters']) => onChange({ parameters })
  return <Modal open width={560} title={t(debug ? 'desktopWorkflow.debugRun' : 'desktopWorkflow.startRun')} onCancel={onClose} onOk={() => { if (!busy && (ready || unconfirmed)) void onSubmit() }} confirmLoading={busy} okText={t(remote && unconfirmed ? 'desktopWorkflow.remote.receipt' : 'desktopWorkflow.run')} okButtonProps={{ disabled: !ready && !unconfirmed }} closable={!busy} mask={{ closable: !busy }} cancelButtonProps={{ disabled: busy }}>
    <div className={layout.content}>
      <div className={layout.identity}><Play size={18} /><strong>{script.name}</strong><span>v{script.revision}</span></div>
      <section className={layout.section}>
      <h4><Monitor size={15} />{t('desktopWorkflow.runTarget')}</h4>
      {scoped ? <WindowRunSelection groups={groups} gateway={elementGateway} windows={windows} selection={launch.windowTargets}
        preferred={{ ...launch.preferredWindows, ...preferredWindows }} explicit={preferredWindows}
        disabled={busy || unconfirmed} onChange={windowTargets => onChange({ windowTargets })} /> : <>
      {!mixed && !requirements.window && <Segmented<'session' | 'profile' | 'host'> block disabled={busy || unconfirmed} value={mode} options={[{ value: 'host', label: t(remote ? 'desktopWorkflow.remote.host' : 'hostDesktop.localDesktop') }, { value: 'session', label: t('desktopWorkflow.existingSession') }, { value: 'profile', label: t('desktopWorkflow.savedProfile') }]} onChange={(value) => onTargetChange({ mode: value })} />}
      {mode === 'profile' ? <Select aria-label={t('desktopWorkflow.selectTarget')} disabled={busy || unconfirmed}
        placeholder={t('desktopWorkflow.selectTarget')} value={target} onSelect={id => onTargetChange({ mode, id })}
        options={profiles.map(p => ({ value: p.id, label: `${p.name} · ${p.protocol.toUpperCase()}` }))} />
        : <WorkflowSourceSelect label={t(requirements.window ? 'desktopWorkflow.elements.selectWindow' : 'desktopWorkflow.selectTarget')}
          target={selection} onSelect={onTargetChange} disabled={busy || unconfirmed}
          hostSources={mode === 'host' ? sources : undefined}
          hostSourceStatus={mode === 'host' ? hostStatus : undefined}
          sessions={mode === 'session' ? sessions : undefined} sessionStatus={mode === 'session' ? sessionStatus : undefined} />}
      {requirements.window && windows.error && <Alert type="error" title={workflowError(windows.error, t)} />}
      {requirements.window && requirements.conflictingStep && <Alert type="warning" title={t('desktopWorkflow.elements.conflict', { step: requirements.conflictingStep.name || requirements.conflictingStep.id })} />}
      {target && !available && !loading && <Alert type="warning" title={t('desktopWorkflow.targetUnavailable')} />}
      {!remote && mode === 'host' && !requirements.window && <Alert type="info" title={t('hostDesktop.inputHint')} />}
      {mode === 'profile' && <Alert type="info" title={t('desktopWorkflow.reuseConnection')} description={t('desktopWorkflow.temporaryConnectionHint')} />}
      </>}
      {mixed && <MixedWindowSummary definition={definition} gateway={elementGateway} />}
      </section>
      <section className={layout.section}>
      <h4><ShieldCheck size={15} />{t('desktopWorkflow.runConsent')}</h4>
      <p className={styles.hint}>{t(mixed ? 'desktopWorkflow.windows.mixedConsent' : scoped ? 'desktopWorkflow.windows.runConsent' : requirements.window ? requirements.writes ? 'desktopWorkflow.elements.runWrite' : 'desktopWorkflow.elements.runRead' : 'desktopWorkflow.runLimits')}</p>
      {remote && <p className={styles.hint}>{t(debug ? 'desktopWorkflow.remote.debugConsent' : 'desktopWorkflow.remote.consent')}</p>}
      {remote && request && !launch.request && (current?.error ? <Alert type="warning" title={workflowError(current.error, t)}
        action={<Button onClick={() => refresh(value => value + 1)}>{t('app.retry')}</Button>} />
        : <p role="status" className={styles.hint}>{current?.result ? t('desktopWorkflow.remote.checked', {
          target: current.result.protocol === 'host' ? t('desktopWorkflow.remote.host') : current.result.name + ' · ' + current.result.protocol.toUpperCase(),
        }) : t('desktopWorkflow.remote.checking')}</p>)}
      {!remote && mode === 'host' && !mixed && !scoped && !requirements.window && <Checkbox disabled={busy || unconfirmed} checked={takeover} onChange={(e) => setTakeover(e.target.checked)}>{t('desktopWorkflow.allowTakeover')}</Checkbox>}
      {!scoped && mode === 'profile' && <Checkbox disabled={busy || unconfirmed} checked={keep} onChange={(e) => setKeep(e.target.checked)}>{t('desktopWorkflow.keepConnection')}</Checkbox>}
      </section>
      {definition.parameters.length > 0 && <section className={layout.section}>
      <h4><SlidersHorizontal size={15} />{t('desktopWorkflow.parameters')}</h4>
      {definition.parameters.map((p) => <label key={p.id}>{p.name || p.id}{p.sensitive && <span className={styles.hint}> · {t('desktopWorkflow.runtimeOnly')}</span>}
        {p.type === 'boolean' ? <Switch disabled={busy || unconfirmed} checked={parameters[p.id] === true} onChange={(v) => setParameters({ ...parameters, [p.id]: v })} /> : p.type === 'number' ? <InputNumber disabled={busy || unconfirmed} precision={0} min={-2147483647} max={2147483647} value={Number(parameters[p.id])} onChange={(v) => setParameters({ ...parameters, [p.id]: v ?? 0 })} /> : p.sensitive ? <Input.Password disabled={busy || unconfirmed} autoComplete="off" value={String(parameters[p.id] ?? '')} onChange={(e) => setParameters({ ...parameters, [p.id]: e.target.value })} /> : <Input disabled={busy || unconfirmed} value={String(parameters[p.id] ?? '')} onChange={(e) => setParameters({ ...parameters, [p.id]: e.target.value })} />}
      </label>)}
      </section>}
      {unconfirmed && <Alert type="warning" title={t('desktopWorkflow.requestUnconfirmed')} />}
      {error != null && <Alert type="error" title={workflowError(error, t)} />}
    </div>
  </Modal>
}
