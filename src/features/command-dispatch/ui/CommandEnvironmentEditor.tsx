import { Button, Input, Popconfirm } from 'antd'
import { ArrowRight, BookmarkPlus, Check, Clock3, Info, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandContextInput, CommandEnvironmentPreset } from '#entities/command-dispatch'
import type { Session } from '#entities/session'
import { TermousApiError } from '#shared/api'
import { EditorModeContext, SelectControl } from '#shared/ui'
import { environmentDraft, environmentValues, type EnvironmentDraft } from '../model/commandEnvironment'
import type { CommandPresets } from '../model/useCommandPresets'
import { useCommandDispatchRuntime } from '../runtime/commandDispatchContext'
import { EnvironmentDetails } from './environment/EnvironmentDetails'
import { managerInput, sameEnvironmentVersion } from './environment/catalog'
import { ManagementChoice } from './environment/ManagementChoice'
import { environmentDraftChanged, validEnvironmentName } from './environment/formDraft'
import { CommandEnvironmentFields } from './CommandEnvironmentFields'
import { CommandPresetList } from './CommandEnvironmentMenu'
import { templatePreset } from '../model/commandTemplates'
import styles from './CommandEnvironment.module.scss'

interface EditorProps {
  target: Session
  busy: boolean
  setBusy: (value: boolean) => void
  hasNext: boolean
  onClose: () => void
  presets: CommandPresets
  onApply: (input: Omit<CommandContextInput, 'session_id'>) => Promise<void>
  onPresetChanged: (id: string, revision: number) => void
}

export function CommandEnvironmentEditor({ target, busy, setBusy, hasNext, onClose, onApply, presets, onPresetChanged }: EditorProps) {
  const { t } = useTranslation()
  const { api } = useCommandDispatchRuntime()
  const profile = target.ssh_profile_id
  const [selection, setSelection] = useState<CommandEnvironmentPreset>()
  const selected = selection?.id ?? ''
  const [keep, setKeep] = useState(false)
  const [global, setGlobal] = useState(false)
  // 浏览或编辑已有预设时保留临时草稿，预设中的变量值只在编辑期间持有。
  const [temporary, setTemporary] = useState(() => environmentDraft())
  const [presetDraft, setPresetDraft] = useState<{
    preset: CommandEnvironmentPreset
    initial: EnvironmentDraft
    current: EnvironmentDraft
  }>()
  const draft = presetDraft?.current ?? temporary
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [failure, setFailure] = useState<{ key: string; variable?: string }>()
  const currentApi = useRef<typeof api | null>(null)
  const contextRequest = useRef('')
  // 编辑期间固定读取正文时的版本，摘要刷新不能把旧草稿变成新版本的更新请求。
  const preset = presetDraft?.preset ?? selection
  const stale = !!preset && !sameEnvironmentVersion(preset, presets.items.find(item => item.id === selected))
  const values = environmentValues(draft, target)
  const locked = busy || presets.loading || stale || (!!preset && presets.failed)

  useEffect(() => {
    currentApi.current = api
    return () => { currentApi.current = null }
  }, [api])
  // 仅保留请求标识。未收到创建回执时，原样重试可以取回已有环境，不占用新名额。
  useEffect(() => { contextRequest.current = '' }, [api, draft, preset])

  function select(value?: CommandEnvironmentPreset) {
    setGlobal(false)
    setSelection(value)
    setKeep(false)
    setEditing(false)
    setFailure(undefined)
    setName('')
    setPresetDraft(undefined)
  }

  async function run(operation: () => Promise<void>) {
    if (locked) return
    setBusy(true)
    setFailure(undefined)
    try { await operation() }
    catch (error) {
      if (currentApi.current !== api) return
      const details = error instanceof TermousApiError ? error.details : undefined
      if (details?.reason === 'reserved_variable' && typeof details.variable === 'string') {
        setFailure({ key: 'reservedVariable', variable: details.variable })
      } else {
        setFailure({ key: error instanceof TermousApiError && [404, 409].includes(error.status) ? 'changed' : 'failed' })
      }
    } finally { setBusy(false) }
  }

  async function edit() {
    if (preset) {
      const record = await api.environmentPreset(preset.id)
      if (currentApi.current !== api) return
      if (record.ssh_profile_id !== profile || record.revision !== preset.revision) { setFailure({ key: 'changed' }); return }
      const initial = environmentDraft(record)
      setPresetDraft({ preset, initial, current: initial })
      setName(record.name)
    }
    setEditing(true)
  }

  async function save() {
    if (!profile || typeof values === 'string') return
    const routes = preset ? undefined : (await api.environmentCatalog([profile], { sessionIds: [target.id] })).route_tokens
    if (currentApi.current !== api) return
    if (!preset && !routes?.[profile]) { setFailure({ key: 'changed' }); return }
    if (global && !preset) {
      const template = await api.saveEnvironmentTemplate('', {
        ...values, name: name.trim(), ssh_profile_ids: [profile], route_tokens: routes,
      })
      if (currentApi.current !== api) return
      const link = template.bindings.find(item => item.ssh_profile_id === profile)
      if (!link) { setFailure({ key: 'changed' }); return }
      const info = templatePreset(template, link)
      presets.save(info)
      setTemporary(environmentDraft())
      select(info)
      return
    }
    const input = { ...values, name: name.trim(), ssh_profile_id: profile }
    const record = preset ? await api.updateEnvironmentPreset(preset.id, { ...input, expected_revision: preset.revision, ...managerInput(preset, keep) })
      : await api.createEnvironmentPreset({ ...input, route_confirmation: routes?.[profile] })
    if (currentApi.current !== api) return
    if (preset) onPresetChanged(preset.id, preset.revision)
    const { id, ssh_profile_id, revision, cwd, shell, platforms } = record
    const names = Object.keys(values.env)
    if (values.path_entries.length) names.push('PATH')
    const info = { id, ssh_profile_id, revision, name: record.name, cwd, shell, platforms, variable_names: names.sort(), ownership: record.ownership }
    presets.save(info)
    if (!preset) setTemporary(environmentDraft())
    select(info)
  }

  async function remove() {
    if (!preset) return
    await api.deleteEnvironmentPreset(preset.id, preset.revision)
    if (currentApi.current !== api) return
    onPresetChanged(preset.id, preset.revision)
    presets.remove(preset.id)
    select()
  }

  async function apply() {
    const source = preset ? { preset_id: preset.id, expected_revision: preset.revision } : values
    if (editing || (selected && !preset) || typeof source === 'string') return
    contextRequest.current ||= crypto.randomUUID()
    await onApply({ client_request_id: contextRequest.current, ...source })
    contextRequest.current = ''
  }

  const validName = validEnvironmentName(name)
  const unchanged = !!presetDraft && name.trim() === preset?.name && !environmentDraftChanged(presetDraft.initial, draft)
  const error = stale ? 'changed' : failure?.key || (editing && name && !validName ? 'invalidName'
    : (!preset || editing) && typeof values === 'string' ? values : '')
  return <>
    <div className={styles.workspace} data-editing={editing}>
      {profile && <aside className={styles.sidebar} aria-label={t('commandDispatch.environment.preset')}>
        <button type="button" className={styles.temporary} disabled={busy || editing} aria-pressed={!preset}
          onClick={() => { if (preset) select() }}>
          <Clock3 size={16} />{t('commandDispatch.environment.temporary')}
          {!preset && <Check size={14} aria-hidden="true" />}
        </button>
        <strong>{t('commandDispatch.environment.presets')}
          {!!presets.items.length && <span>{presets.items.length}</span>}
        </strong>
        <CommandPresetList presets={presets} selected={selected} revision={preset?.revision} disabled={busy || editing}
          runtime={target.ssh_runtime} onSelect={select} />
      </aside>}
      <div className={styles.form} key={editing ? 'edit' : 'preview:' + selected}>
        {!editing && !preset && <div className={styles.intro}>
          <h3>{t('commandDispatch.environment.settings')}</h3>
          <p>{t('commandDispatch.environment.temporaryHint')}</p>
        </div>}
        {editing && <EditorModeContext mode={preset ? 'edit' : 'create'} size="compact"
          label={t(preset ? 'app.edit' : 'app.add')}
          title={<strong>{t(global ? 'commandDispatch.environment.global' : 'commandDispatch.environment.personal')}</strong>} />}
        {editing && <div className={styles.fields}>
          <label>{t('commandDispatch.environment.name')}
            <Input autoComplete="off" autoFocus disabled={busy} value={name} aria-invalid={!!name && !validName}
              onChange={event => { setName(event.target.value); setFailure(undefined) }} />
          </label>
          {!preset && <label>{t('commandDispatch.environment.saveType')}
            <SelectControl value={global ? 'global' : 'personal'} disabled={busy}
              aria-label={t('commandDispatch.environment.saveType')} onChange={value => { setGlobal(value === 'global'); setFailure(undefined) }}
              options={['personal', 'global'].map(value => ({ value, label: t(`commandDispatch.environment.${value}`) }))} />
          </label>}
        </div>}
        {preset && !editing ? <EnvironmentDetails item={preset}>
          {!preset.template_id && <>
            <Button disabled={locked} icon={<Pencil size={14} />} onClick={() => void run(edit)}>{t('app.edit')}</Button>
            <Popconfirm title={t('commandDispatch.environment.confirm', { name: preset.name })} onConfirm={() => run(remove)}
              okText={t('app.delete')} okButtonProps={{ danger: true }} cancelText={t('app.cancel')}>
              <Button type="text" danger disabled={locked} icon={<Trash2 size={14} />}>{t('app.delete')}</Button>
            </Popconfirm>
          </>}
        </EnvironmentDetails> : <CommandEnvironmentFields target={target} value={draft} disabled={busy} onChange={next => {
          setFailure(undefined)
          if (presetDraft) setPresetDraft({ ...presetDraft, current: next })
          else setTemporary(next)
        }} />}
        {editing && global && <p className={styles.hint}>{t('commandDispatch.environment.newTemplateHint')}</p>}
        {editing && <ManagementChoice item={preset} keep={keep} disabled={busy} onChange={setKeep} />}
      </div>
    </div>
    {error && error !== 'missingVariableName' && <div className={styles.error} role="alert">{t(`commandDispatch.environment.${error}`, { variable: failure?.variable })}</div>}
    <div className={styles.actions}>
      {editing ? <>
        <p className={styles.hint}><Info size={14} />{t('commandDispatch.environment.scopeHint')}</p>
        <Button disabled={busy} onClick={() => select(selection)}>{t('app.cancel')}</Button>
        <Button type="primary" loading={busy} disabled={locked || !validName || unchanged || typeof values === 'string'}
          onClick={() => void run(save)}>{t('app.save')}</Button>
      </> : <>
        {profile && !preset && <Button type="text" icon={<BookmarkPlus size={15} />} className={styles['save-as']}
          disabled={locked || presets.failed} onClick={() => void run(edit)}>{t('commandDispatch.environment.saveAs')}</Button>}
        <Button disabled={busy} onClick={onClose}>{t('app.close')}</Button>
        <Button type="primary" icon={hasNext ? <ArrowRight size={14} /> : <Check size={14} />} loading={busy}
          disabled={locked || (!!selected && !preset) || (!preset && typeof values === 'string')}
          onClick={() => void run(apply)}>{t(hasNext ? 'commandDispatch.environment.next' : 'commandDispatch.environment.apply')}</Button>
      </>}
    </div>
  </>
}
