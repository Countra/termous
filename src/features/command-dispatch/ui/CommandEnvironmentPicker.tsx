import { Modal, Popconfirm } from 'antd'
import { ChevronDown, CircleCheck, FolderCog, LoaderCircle, Server, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { describeCommandEnvironment } from '#common/contracts'
import type { CommandContextInput } from '#entities/command-dispatch'
import { sessionCommandMode, type Session } from '#entities/session'
import { TermousApiError } from '#shared/api'
import { FilterPopover, modalSurfaceStyles, SelectControl } from '#shared/ui'
import { environmentSessionKey, supportsMode } from '../model/commandEnvironment'
import type { useCommandEnvironment } from '../model/useCommandEnvironment'
import { useCommandPresets } from '../model/useCommandPresets'
import { useCommandDispatchRuntime } from '../runtime/commandDispatchContext'
import { CommandEnvironmentEditor } from './CommandEnvironmentEditor'
import { CommandEnvironmentMenu, CommandModeIcon } from './CommandEnvironmentMenu'
import { CommandEnvironmentManager, type CommandEnvironmentDirectory } from './environment/CommandEnvironmentManager'
import dialog from './EnvironmentDialog.module.scss'
import styles from './CommandEnvironment.module.scss'

interface PickerProps {
  directory: CommandEnvironmentDirectory
  environment: ReturnType<typeof useCommandEnvironment>
  targets: Session[]
  resolveTitle: (session: Session) => string
  disabled: boolean
  onBusyChange: (value: boolean) => void
}

export function CommandEnvironmentPicker({ environment, targets, directory, resolveTitle, disabled, onBusyChange }: PickerProps) {
  const { t } = useTranslation()
  const { api } = useCommandDispatchRuntime()
  const [view, setView] = useState<'menu' | 'custom' | 'manage'>()
  const [busy, setBusy] = useState(false)
  const [targetId, setTargetId] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const owner = useRef<typeof api | null>(null)
  const { mode, contexts } = environment
  const bound = (target: Session) => contexts.get(environmentSessionKey(target))
  const single = targets.length === 1
  const first = targets[0] && bound(targets[0])
  const missing = targets.filter(target => !bound(target))
  const coverage = t('commandDispatch.environment.coverage', { count: targets.length - missing.length, total: targets.length })
  const firstMode = targets[0] && sessionCommandMode(targets[0].ssh_runtime)
  const defaultMode = (firstMode === 'interactive' || firstMode === 'isolated')
    && targets.every(item => sessionCommandMode(item.ssh_runtime) === firstMode) ? firstMode : undefined
  const label = mode === 'auto' && defaultMode
    ? t('commandDispatch.environment.autoLabel', { mode: t(`commandDispatch.environment.${defaultMode}`) })
    : mode !== 'configured' ? t(`commandDispatch.environment.${mode}`)
    : !single ? coverage : first ? first.name || t('commandDispatch.environment.temporary') : t('commandDispatch.environment.pending')
  const target = targets.find(item => item.id === targetId) ?? missing[0] ?? targets[0]
  const context = target && bound(target)
  const next = missing.find(item => item !== target)
  const modal = view === 'custom' || view === 'manage'
  const supported = targets.length > 0 && targets.every(item => supportsMode(item, 'configured'))
  const presets = useCommandPresets(supported && (view === 'custom' || (single && view === 'menu')) ? target?.ssh_profile_id : undefined)

  useLayoutEffect(() => {
    owner.current = api
    return () => { owner.current = null }
  }, [api])
  useLayoutEffect(() => {
    if (!busy) return
    onBusyChange(true)
    return () => onBusyChange(false)
  }, [busy, onBusyChange])

  function close() {
    setView(undefined)
    setTargetId('')
    trigger.current?.focus({ preventScroll: true })
  }

  // 快捷切换和完整编辑共用回执校验。切换目标时选择器会卸载，迟到的环境只在原窗口释放。
  async function apply(input: Omit<CommandContextInput, 'session_id'>) {
    if (!target || !supported || disabled) return
    const result = await api.createExecutionContext({ ...input, session_id: target.id })
    if (owner.current !== api || result.session_id !== target.id || result.preset_id !== input.preset_id
      || result.revision !== input.expected_revision) {
      environment.close(result)
      throw new TermousApiError('执行环境已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409)
    }
    if (input.preset_id) presets.remember(input.preset_id)
    environment.setContexts([{ target, context: result }])
    if (next) setTargetId(next.id)
    else close()
  }

  async function applyBatch(items: CommandContextInput[]) {
    if (!supported || disabled || owner.current !== api || items.length !== targets.length) {
      throw new TermousApiError('当前会话已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409)
    }
    const received = await api.createExecutionContexts(items)
    if (owner.current !== api || received.length !== items.length ||
      new Set(received.map(item => item.context_id)).size !== items.length ||
      received.some((item, i) => item.session_id !== targets[i]?.id || item.preset_id !== items[i]?.preset_id ||
        item.revision !== items[i]?.expected_revision)) {
      received.forEach(environment.close)
      throw new TermousApiError('执行环境已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409)
    }
    environment.setContexts(received.map((context, i) => ({ context, target: targets[i]! })))
    const recent = new Map(received.map((item, i) => [targets[i]!.ssh_profile_id, item.preset_id!]))
    for (const [profile, preset] of recent) presets.remember(preset, profile)
    close()
  }

  return <>
    <FilterPopover placement="topLeft" open={view === 'menu'} destroyOnHidden
      onOpenChange={open => { if (!busy && !modal) setView(open ? 'menu' : undefined) }}
      content={<CommandEnvironmentMenu trigger={trigger} mode={mode} defaultMode={defaultMode} targets={targets} current={single ? first : undefined}
        presets={presets} busy={busy} setBusy={setBusy} apply={apply} onClose={close} applyBatch={applyBatch}
        profileLabel={id => {
          const session = targets.find(item => item.ssh_profile_id === id)
          const profile = directory.sshAccessProfiles.find(item => item.id === id)
          if (!profile) return session ? resolveTitle(session) : id
          const host = session ? resolveTitle(session) : directory.hostAssets.find(item => item.id === profile.host_id)?.name
          return [host, profile.name, profile.username + '@' + profile.address + ':' + profile.port].filter(Boolean).join(' · ')
        }}
        onSelect={value => { environment.setDefault(value); close() }}
        onConfigure={value => { if (target) { setTargetId(target.id); setView(value) } }} />}>
      <button type="button" className={styles.trigger} ref={trigger} data-tour="command-environment" disabled={disabled || !targets.length}
        aria-label={t('commandDispatch.environment.title')} aria-description={label} title={t('commandDispatch.environment.mode') + ' · ' + label} aria-expanded={!!view}
        data-active={mode !== 'auto'} data-incomplete={!!targets.length && !environment.options}
        onKeyDown={event => {
          if (view === 'menu' && event.key === 'Escape') {
            event.stopPropagation()
            if (!busy) close()
          }
        }}>
        {busy ? <LoaderCircle size={15} aria-hidden="true" className={styles.spinner} /> : <CommandModeIcon mode={mode} />}
        <span>{label}</span><ChevronDown size={13} aria-hidden="true" />
      </button>
    </FilterPopover>
    {view === 'manage' && <CommandEnvironmentManager directory={directory}
      initialProfileId={single ? target?.ssh_profile_id : undefined} initialPresetId={single ? first?.preset_id : undefined} onClose={close} />}
    {view === 'custom' && target && <Modal centered open width={target.ssh_profile_id ? 784 : 554}
      rootClassName={modalSurfaceStyles.root} className={dialog.dialog + ' ' + styles.dialog}
      title={<div className={dialog.header}>
        <span className={dialog.symbol}><FolderCog size={18} aria-hidden="true" /></span>
        <span className={styles.title}>{t('commandDispatch.environment.title')}</span>
        {single ? <span className={styles.session} title={resolveTitle(target)}>
          <Server size={14} aria-hidden="true" /><span>{resolveTitle(target)}</span>
        </span> : <span className={styles.coverage}>{coverage}</span>}
      </div>}
      onCancel={close} mask={{ closable: false }} keyboard={!busy} closable={!busy} footer={null}>
      {(!single || context) && <div className={styles.target}>
        {!single && <>
          <Server size={14} aria-hidden="true" />
          <span>{t('commandDispatch.environment.target')}</span>
          <SelectControl value={target.id} className={styles.flex} disabled={busy} size="small"
            aria-label={t('commandDispatch.environment.target')} onChange={setTargetId}
            options={targets.map(item => ({
              value: item.id, label: (bound(item) ? '✓ ' : '') + resolveTitle(item),
            }))} />
        </>}
        {context && <div className={styles.active}>
          <CircleCheck size={13} aria-hidden="true" />
          <span title={describeCommandEnvironment(context, t('commandDispatch.environment.temporary'))}>
            {t('commandDispatch.environment.applied')} · {context.name || context.cwd || t('commandDispatch.environment.temporary')}
          </span>
          <Popconfirm title={t('commandDispatch.environment.confirmClose')} onConfirm={() => environment.closeSelected(context)}
            okText={t('app.close')} cancelText={t('app.cancel')} okButtonProps={{ danger: true }}>
            <button type="button" disabled={busy} aria-label={t('commandDispatch.environment.close')} title={t('commandDispatch.environment.close')}>
              <X size={14} aria-hidden="true" />
            </button>
          </Popconfirm>
        </div>}
      </div>}
      {supported ? <CommandEnvironmentEditor key={environmentSessionKey(target)} target={target}
        presets={presets} busy={busy} setBusy={setBusy} hasNext={!!next} onClose={close}
        onPresetChanged={environment.clearPreset} onApply={apply} />
        : <div role="alert" className={styles.error}>{t('commandDispatch.environment.unsupported')}</div>}
    </Modal>}
  </>
}
