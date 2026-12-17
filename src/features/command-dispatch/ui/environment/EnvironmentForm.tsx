import { Button, Input } from 'antd'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandEnvironmentValues, CommandPresetInput, CommandTemplateInput } from '#entities/command-dispatch'
import { ConfirmDialog, EditorModeContext } from '#shared/ui'
import { environmentDraft, environmentValues } from '../../model/commandEnvironment'
import { CommandEnvironmentFields } from '../CommandEnvironmentFields'
import { environmentDraftChanged, validEnvironmentName } from './formDraft'
import { ProfileSelection } from './ProfileSelection'
import { managerInput, platformLabel, type Entry, type EntryKind, type Platform, type Profile } from './catalog'
import { ManagementChoice } from './ManagementChoice'
import styles from './Manager.module.scss'

export interface EditorSeed {
  kind: EntryKind
  original?: Entry
  profileId?: string
  source?: CommandEnvironmentValues & { name: string }
}

interface Props {
  seed: EditorSeed
  profiles: Map<string, Profile>
  busy: boolean
  stale: boolean
  dirty: boolean
  onCancel: () => void
  onChange: (dirty: boolean) => void
  onSave: (input: CommandTemplateInput | CommandPresetInput, platforms: Platform[]) => void
}

const linux = { platform: 'linux', shells: ['sh', 'bash', 'zsh'] } as const
const windows = { platform: 'windows', shells: ['cmd', 'powershell', 'pwsh'] } as const
const shells = [...linux.shells, ...windows.shells]

export function EnvironmentForm({ seed, profiles, busy, stale, dirty, onCancel, onChange, onSave }: Props) {
  const { t } = useTranslation()
  const { original, source, kind } = seed
  const template = kind === 'template'
  const preset = original && 'ssh_profile_id' in original ? original : undefined
  const [initial] = useState(() => ({
    name: source ? original ? source.name : t('commandEnvironmentManager.copyName', { name: source.name }) : '',
    draft: environmentDraft(source),
    targets: seed.profileId && !(template && original) ? [seed.profileId] : [],
  }))
  const [form, setForm] = useState(initial)
  const [confirm, setConfirm] = useState(false)
  const [keep, setKeep] = useState(false)
  const { name, draft, targets } = form

  function change(patch: Partial<typeof form>) {
    const next = { ...form, ...patch }
    setForm(next)
    onChange(next.name.trim() !== initial.name || next.targets.length !== initial.targets.length
      || next.targets.some((id, index) => id !== initial.targets[index]) || environmentDraftChanged(initial.draft, next.draft))
  }

  // 离线编辑按整份配置推断候选平台，主机档案的默认平台不能替代实际 SSH 探测。
  const posix = environmentValues(draft, linux)
  const win = environmentValues(draft, windows)
  const platforms: Platform[] = []
  if (typeof posix !== 'string') platforms.push('linux')
  if (typeof win !== 'string') platforms.push('windows')
  const preferWindows = windows.shells.some(shell => shell === draft.shell)
    || (!draft.shell && (/^[a-z]:/i.test(draft.cwd || draft.paths) || (!draft.cwd && !draft.paths
      && profiles.get(targets[0] ?? '')?.platform === 'windows')))
  const values = typeof posix !== 'string' ? posix : typeof win !== 'string' ? win : preferWindows ? win : posix
  const missing = targets.some(id => !profiles.has(id))
  const mismatch = !!platforms.length && targets.some(id => {
    const platform = profiles.get(id)?.platform
    return platform && !platforms.includes(platform)
  })
  const invalidName = !validEnvironmentName(name)
  const reason = name && invalidName ? t('commandDispatch.environment.invalidName')
    : values === 'missingVariableName' ? ''
    : typeof values === 'string' ? t(`commandDispatch.environment.${values}`)
    : missing ? t('commandEnvironmentManager.missingProfile')
    : mismatch ? t('commandEnvironmentManager.mismatch')
    : preset?.route_changed && !preset.route_confirmation ? t('commandEnvironmentManager.stale') : ''
  const save = () => {
    setConfirm(false)
    if (stale || invalidName || reason || typeof values === 'string') return
    const input = { ...values, name: name.trim(), ...managerInput(original, keep) }
    if (template) onSave(original ? input : { ...input, ssh_profile_ids: targets }, platforms)
    else if (targets[0]) onSave({
      ...input, ssh_profile_id: targets[0],
      ...(preset?.route_changed ? { route_confirmation: preset.route_confirmation } : {}),
    }, platforms)
  }

  return <>
    <div className={styles.body}>
      <div className={styles.row}>
        <EditorModeContext mode={original ? 'edit' : 'create'} label={t(original ? 'app.edit' : 'app.add')}
          title={<h3>{t(template ? 'commandEnvironmentManager.templateLabel' : 'commandEnvironmentManager.presetLabel')}</h3>} />
        <small>{platformLabel(platforms, t('commandEnvironmentManager.universal'))}</small>
      </div>
      <label>{t('commandEnvironmentManager.name')}
        <Input autoComplete="off" autoFocus value={name} disabled={busy}
          aria-invalid={!!name && invalidName} onChange={event => change({ name: event.target.value })} />
      </label>
      {(!template || !original) && <div className={styles.field}>
        <ProfileSelection multiple={template} value={targets} profiles={profiles} platforms={platforms}
          disabled={busy || !!original} onChange={targets => change({ targets })} />
        {template && <p className={styles.note}>{t('commandEnvironmentManager.newBindingsHint')}</p>}
      </div>}
      <CommandEnvironmentFields target={{ platform: preferWindows ? 'windows' : 'linux', shells }}
        disabled={busy} value={draft} onChange={draft => change({ draft })} />
      <p className={styles.note}>{t('commandDispatch.environment.scopeHint')}</p>
      <ManagementChoice item={original} keep={keep} disabled={busy} onChange={setKeep} />
    </div>
    <div className={styles.footer}>
      {reason && <span className={styles.error} role="alert">{reason}</span>}
      <Button disabled={busy} onClick={onCancel}>{t('app.cancel')}</Button>
      <Button type="primary" loading={busy}
        disabled={stale || typeof values === 'string' || !!reason || invalidName || (!template && !targets.length) || (!!original && !dirty && !preset?.route_changed)}
        onClick={() => preset?.route_changed ? setConfirm(true) : save()}>{t('app.save')}</Button>
    </div>
    <ConfirmDialog open={confirm} title={t('commandEnvironmentManager.relinkTitle')}
      description={t('commandEnvironmentManager.relinkHint', { name: profiles.get(targets[0] ?? '')?.label })}
      confirmLabel={t('commandEnvironmentManager.relinkSave')} onCancel={() => setConfirm(false)} onConfirm={save} />
  </>
}
