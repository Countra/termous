import { App, Button, Input, Popconfirm, Select } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { describeCommandEnvironment } from '#common/contracts'
import type { CommandEnvironmentPreset, CommandExecutionContext } from '#entities/command-dispatch'
import type { Session } from '#entities/session'
import { TermousApiError } from '#shared/api'
import { useCommandDispatchRuntime } from '../runtime/commandDispatchContext'
import { environmentDraft, environmentValues } from '../model/commandEnvironment'
import { CommandEnvironmentFields } from './CommandEnvironmentFields'
import styles from './CommandEnvironment.module.scss'

interface EditorProps {
  target: Session
  busy: boolean
  setBusy: (value: boolean) => void
  hasNext: boolean
  onClose: () => void
  onApply: (context: CommandExecutionContext) => void
  onDiscard: (context: CommandExecutionContext) => void
  onPresetChanged: (id: string, revision: number) => void
}

function lastUsed(key: string) {
  try { return localStorage.getItem(key) }
  catch { return null }
}

export function CommandEnvironmentEditor({ target, busy, setBusy, hasNext, onClose, onApply, onDiscard, onPresetChanged }: EditorProps) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const { api, mcp } = useCommandDispatchRuntime()
  const profile = target.ssh_profile_id
  const storageKey = 'termous.commands.recent.v1.' + profile
  const [presets, setPresets] = useState<CommandEnvironmentPreset[]>([])
  const [clients, setClients] = useState<{ label: string; value: string; available: boolean }[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [grantFailed, setGrantFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(!!profile)
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState(() => environmentDraft())
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [grants, setGrants] = useState<string[]>([])
  const [failure, setFailure] = useState<{ key: string; variable?: string }>()
  const currentApi = useRef<typeof api | null>(null)
  const contextRequest = useRef('')
  const preset = presets.find(item => item.id === selected)
  const recent = lastUsed(storageKey)
  const values = environmentValues(draft, target)
  const locked = busy || loading

  useEffect(() => {
    currentApi.current = api
    return () => { currentApi.current = null }
  }, [api])
  // 仅保留请求标识。未收到创建回执时，原样重试可以取回已有环境，不占用新名额。
  useEffect(() => { contextRequest.current = '' }, [api, draft, preset])
  useEffect(() => {
    if (!profile) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setLoadFailed(false)
    void api.listEnvironmentPresets(profile, { signal }).then(({ items }) => {
      if (!signal.aborted) setPresets(items)
    }).catch(() => { if (!signal.aborted) setLoadFailed(true) })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [api, profile, reload])
  useEffect(() => {
    if (!editing || !mcp) return
    const controller = new AbortController()
    const { signal } = controller
    setGrantFailed(false)
    setClients([])
    void mcp.clients(signal).then(items => {
      if (!signal.aborted) setClients(items.filter(client => client.source === 'external')
        .map(client => ({ label: client.name, value: client.id,
          available: client.enabled && client.scopes.includes('commands:execute') })))
    }).catch(() => { if (!signal.aborted) setGrantFailed(true) })
    return () => controller.abort()
  }, [editing, mcp])

  function remember(value: string) {
    try {
      if (value) localStorage.setItem(storageKey, value)
      else localStorage.removeItem(storageKey)
    } catch { void message.warning(t('commandDispatch.environment.rememberFailed')) }
  }

  function select(value: string) {
    setSelected(value)
    setEditing(false)
    setFailure(undefined)
    setName('')
    setGrants([])
    setDraft(environmentDraft())
  }

  async function run(operation: () => Promise<void>) {
    if (busy) return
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
      setDraft(environmentDraft(record))
      setName(record.name)
      setGrants(record.client_ids ?? [])
    }
    setEditing(true)
  }

  async function save() {
    if (!profile || typeof values === 'string') return
    const input = { ...values, name: name.trim(), ssh_profile_id: profile, client_ids: grants }
    const record = preset ? await api.updateEnvironmentPreset(preset.id, { ...input, expected_revision: preset.revision })
      : await api.createEnvironmentPreset(input)
    if (preset) onPresetChanged(preset.id, preset.revision)
    if (currentApi.current !== api) return
    const { id, ssh_profile_id, revision, cwd, shell, client_ids } = record
    const names = Object.keys(values.env)
    if (values.path_entries.length) names.push('PATH')
    const info = { id, ssh_profile_id, revision, name: record.name, cwd, shell, client_ids, variable_names: names.sort() }
    setPresets(items => [info, ...items.filter(item => item.id !== id)])
    select(record.id)
  }

  async function remove() {
    if (!preset) return
    await api.deleteEnvironmentPreset(preset.id, preset.revision)
    onPresetChanged(preset.id, preset.revision)
    if (lastUsed(storageKey) === preset.id) remember('')
    if (currentApi.current !== api) return
    setPresets(items => items.filter(item => item.id !== preset.id))
    select('')
  }

  async function apply() {
    const source = preset ? { preset_id: preset.id, expected_revision: preset.revision } : values
    if (editing || (selected && !preset) || typeof source === 'string') return
    contextRequest.current ||= crypto.randomUUID()
    const context = await api.createExecutionContext({
      session_id: target.id, client_request_id: contextRequest.current, ...source,
    })
    if (currentApi.current !== api || context.session_id !== target.id || context.preset_id !== preset?.id || context.revision !== preset?.revision) {
      onDiscard(context)
      if (currentApi.current === api) setFailure({ key: 'changed' })
      return
    }
    contextRequest.current = ''
    if (preset) remember(preset.id)
    onApply(context)
  }

  const error = failure?.key || ((!preset || editing) && typeof values === 'string' ? values : '')
  const validName = !!name.trim() && !/[\r\n\0]/.test(name) && new TextEncoder().encode(name.trim()).length <= 128
  return <>
    <div className={styles.form}>
      {profile && !editing && <div className={styles.row}>
        <Select className={styles.flex} disabled={locked} loading={loading} value={selected} onChange={select}
          aria-label={t('commandDispatch.environment.preset')} options={[
            { value: '', label: t('commandDispatch.environment.temporary') },
            ...presets.map(item => ({
              value: item.id, label: item.name + ' · v' + item.revision + (item.id === recent ? ' · ' + t('commandDispatch.environment.recent') : ''),
            })),
          ]} />
        {preset && <>
          <Button disabled={locked} onClick={() => void run(edit)}>{t('app.edit')}</Button>
          <Popconfirm title={t('commandDispatch.environment.confirm', { name: preset.name })} onConfirm={() => run(remove)}
            okText={t('app.delete')} okButtonProps={{ danger: true }} cancelText={t('app.cancel')}>
            <Button danger disabled={locked}>{t('app.delete')}</Button>
          </Popconfirm>
        </>}
      </div>}
      {loadFailed && <div className={styles.row} role="alert">
        <span className={styles.error}>{t('commandDispatch.environment.loadFailed')}</span>
        <Button size="small" disabled={busy} onClick={() => setReload(value => value + 1)}>{t('app.retry')}</Button>
      </div>}
      {editing && <label>{t('commandDispatch.environment.name')}
        <Input autoComplete="off" disabled={busy} value={name} onChange={event => setName(event.target.value)} />
      </label>}
      {preset && !editing ? <div className={styles.summary}>{describeCommandEnvironment(preset, '')}</div>
        : <CommandEnvironmentFields target={target} value={draft} disabled={busy} onChange={next => {
          setFailure(undefined)
          setDraft(next)
        }} />}
      {editing && <>
        <label>{t('commandDispatch.environment.clients')}
          <Select mode="multiple" disabled={busy || grantFailed} aria-label={t('commandDispatch.environment.clients')}
            value={grants} options={clients.map(client => ({ value: client.value, label: client.available
              ? client.label : client.label + ' · ' + t('commandDispatch.environment.noExecute'),
              disabled: !client.available && !grants.includes(client.value) }))}
            onChange={setGrants} maxCount={128} />
        </label>
        <p className={styles.hint}>{t('commandDispatch.environment.grantHint')}</p>
        {grantFailed && <div className={styles.error} role="alert">{t('commandDispatch.environment.clientsFailed')}</div>}
      </>}
    </div>
    {error && <div className={styles.error} role="alert">{t(`commandDispatch.environment.${error}`, { variable: failure?.variable })}</div>}
    <div className={styles.actions}>
      {editing ? <>
        <Button disabled={busy} onClick={() => preset ? select(preset.id) : setEditing(false)}>{t('app.cancel')}</Button>
        <Button type="primary" loading={busy} disabled={!validName || typeof values === 'string'}
          onClick={() => void run(save)}>{t('app.save')}</Button>
      </> : <>
        {profile && !preset && <Button disabled={locked || loadFailed} onClick={() => void run(edit)}>{t('commandDispatch.environment.saveAs')}</Button>}
        <Button disabled={busy} onClick={onClose}>{t('app.close')}</Button>
        <Button type="primary" loading={busy} disabled={locked || (!preset && typeof values === 'string')}
          onClick={() => void run(apply)}>{t(hasNext ? 'commandDispatch.environment.next' : 'commandDispatch.environment.apply')}</Button>
      </>}
    </div>
  </>
}
