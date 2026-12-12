import { Button, Select } from 'antd'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentResourceReference, AgentSSHSlotResourceBinding } from '#entities/agent'
import type { CommandEnvironmentPreset } from '#entities/command-dispatch'
import { customSelectStyles, uiStyles } from '#shared/ui'
import type { AgentWorkspaceResourceContext } from '../model/types.ts'
import styles from './AgentResourceBindingControl.module.scss'

interface Props {
  binding: AgentSSHSlotResourceBinding
  canUse?: boolean
  list: NonNullable<AgentWorkspaceResourceContext['listEnvironmentPresets']>
  subscribe?: AgentWorkspaceResourceContext['subscribeEnvironmentChanges']
  disabled: boolean
  onSelect: (reference: AgentResourceReference) => void
}

export function AgentSSHEnvironmentControl({ binding, canUse, list, subscribe, disabled, onSelect }: Props) {
  const { t } = useTranslation()
  const [presets, setPresets] = useState<CommandEnvironmentPreset[]>()
  const [failed, setFailed] = useState(false)
  const [choice, setChoice] = useState<string>()
  const profile = binding.ssh_profile_id
  const pinned = binding.environment_preset_id ? `${binding.environment_preset_id}:${binding.environment_preset_revision}` : ''
  useEffect(() => {
    let controller: AbortController | undefined
    setPresets(undefined)
    setFailed(false)
    setChoice(undefined)
    if (canUse === false && !pinned) return
    function refresh() {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      void list(profile, { signal }).then(({ items }) => {
        if (signal.aborted) return
        setFailed(false)
        setPresets(items.filter(item => item.ssh_profile_id === profile))
      }, () => {
        if (!signal.aborted) setFailed(true)
      })
    }
    refresh()
    const unsubscribe = subscribe?.(refresh)
    return () => { unsubscribe?.(); controller?.abort() }
  }, [list, profile, subscribe, canUse, pinned])

  const key = (preset: CommandEnvironmentPreset) => `${preset.id}:${preset.revision}`
  const active = choice ?? pinned
  const stale = Boolean(active && presets && !presets.some(preset => key(preset) === active && !preset.route_changed))
  const selected = presets?.find(preset => key(preset) === choice && !preset.route_changed)
  const changed = choice !== pinned && (choice === '' || (canUse !== false && !failed && Boolean(selected)))
  const apply = () => {
    if (disabled || !changed) return
    const fields = selected
      ? { environment_preset_id: selected.id, environment_preset_revision: selected.revision }
      : { clear_environment_preset: true }
    onSelect(binding.kind === 'ssh_session'
      ? { kind: binding.kind, session_id: binding.session_id, ...fields }
      : { kind: binding.kind, ssh_profile_id: profile, ...fields })
  }
  return (
    <div className={styles.rebind}>
      <span className={styles['reference-hint']}>{t('agent.resource.environment')}</span>
      <Select
        aria-label={t('agent.resource.environment')}
        className={`${customSelectStyles.select} ${styles.select} termous-select`}
        classNames={{ popup: { root: `${customSelectStyles['select-popup']} termous-select-popup` } }}
        loading={!presets && !failed && (canUse !== false || Boolean(pinned))}
        disabled={disabled || !pinned && (!presets || canUse === false)}
        value={active}
        onChange={setChoice}
        options={[
          { value: '', label: t('agent.resource.noEnvironment') },
          ...(active && !presets?.some(preset => key(preset) === active)
            ? [{ value: active, label: active.replace(/:(\d+)$/, ' · v$1'), disabled: true }] : []),
          ...(presets ?? []).map(preset => ({
            value: key(preset),
            disabled: canUse === false || preset.route_changed,
            label: [preset.name, preset.template_id && t('commandDispatch.environment.global'),
              'v' + (preset.template_revision ?? preset.revision),
              preset.route_changed && t('commandDispatch.environment.routeChanged')].filter(Boolean).join(' · '),
          })),
        ]}
      />
      {canUse === false ? <p role="status" className={styles['reference-hint']}>{t('agent.resource.environmentUnauthorized')}</p>
        : failed || stale ? <p role="status" className={styles.warning}>{t(failed
          ? 'agent.resource.loadEnvironmentFailed' : 'agent.resource.staleEnvironment')}</p>
          : !active && <p className={styles['reference-hint']}>{t('agent.resource.environmentChoiceHint')}</p>}
      {changed && <Button size="small" className={uiStyles['secondary-button']} disabled={disabled} onClick={apply}>
        {t('agent.resource.applyEnvironment')}
      </Button>}
    </div>
  )
}
