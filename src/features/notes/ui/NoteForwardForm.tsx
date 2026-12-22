import { Alert, Input } from 'antd'
import { Layers2, Plus, Save } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteForwardDialog, type NoteForwardSpec, type NoteResource } from '#entities/note'
import { ForwardEditorFields, ForwardModeSelector } from '#features/forwards'
import { SelectControl } from '#shared/ui'
import styles from './NoteForwardForm.module.scss'

export function NoteForwardForm({value, resources, defaultSshId, close, save}: {
  defaultSshId?: string
  value?: NoteForwardSpec; resources: NoteResource[]; close: () => void; save: (spec: NoteForwardSpec) => void
}) {
  const {t} = useTranslation()
  const id = useId()
  const [draft, setDraft] = useState(() => ({
    mode: value?.mode ?? 'local', name: value?.name ?? '',
    ssh_profile_id: value?.ssh_profile_id, bind_host: value?.bind_host ?? '127.0.0.1',
    bind_port: value?.bind_port ?? null, target_host: value?.target_host ?? '127.0.0.1',
    target_port: value?.target_port ?? null,
  }))
  const patch = (fields: Partial<typeof draft>) => setDraft(current => ({...current, ...fields}))
  const profiles = resources.filter(resource => resource.kind === 'ssh_profile')
  const templates = resources.flatMap(resource => resource.forwardRoute ? [{id: resource.id, label: resource.label, config: resource.forwardRoute}] : [])
  // 仅新建时跟随会话默认值，资源异步更新不能覆盖编辑、模板或手动选择。
  const profileId = draft.ssh_profile_id ?? defaultSshId ?? ''
  const profileAvailable = profiles.some(profile => profile.id === profileId)
  const missingProfile = Boolean(profileId) && !profileAvailable
  const profileOptions = profiles.map(profile => ({value: profile.id, label: profile.label}))
  const bindHost = normalizeHost(draft.bind_host)
  const targetHost = draft.mode === 'dynamic' ? '' : normalizeHost(draft.target_host)
  const invalidHost = bindHost === undefined || targetHost === undefined
  const valid = profileAvailable && !invalidHost && validPort(draft.bind_port) &&
    (draft.mode === 'dynamic' || targetHost !== '' && validPort(draft.target_port))
  function submit() {
    if (!valid) return
    save({
      version: 1, mode: draft.mode, name: draft.name.trim(), ssh_profile_id: profileId,
      bind_host: bindHost || '127.0.0.1', bind_port: draft.bind_port!,
      ...(draft.mode !== 'dynamic' ? {target_host: targetHost, target_port: draft.target_port!} : {}),
    })
  }
  return <NoteForwardDialog title={t(value ? 'notes.forward.editTitle' : 'notes.forward.insertTitle')} width={600}
    action={t(value ? 'notes.forward.update' : 'notes.forward.insert')} icon={value ? Save : Plus}
    disabled={!valid} onClose={close} onConfirm={submit}>
    <div className={styles.form}>
      {!value && templates.length > 0 && <div className={styles.template}>
        <label htmlFor={`${id}-template`}><Layers2 size={15} aria-hidden="true" />{t('notes.forward.template')}</label>
        <SelectControl id={`${id}-template`} value={null} placeholder={t('notes.forward.chooseTemplate')} showSearch={{optionFilterProp: 'label'}}
          options={templates.map(item => ({value: item.id, label: `${item.label} · ${t(`notes.forward.${item.config.mode}`)}`}))}
          onChange={key => {
            const config = templates.find(template => template.id === key)?.config
            if (!config) return
            patch({mode: config.mode, ssh_profile_id: config.ssh_profile_id, bind_host: config.bind_host, bind_port: config.bind_port,
              target_host: config.target_host ?? '', target_port: config.target_port ?? null})
          }} />
      </div>}
      <div className={styles['mode-field']} data-mode={draft.mode}>
        <span className={styles['section-label']}>{t('notes.forward.mode')}</span>
        <ForwardModeSelector ariaLabel={t('notes.forward.mode')} value={draft.mode}
          modeLabel={mode => t(`notes.forward.${mode}`)} onChange={mode => patch({mode})} />
      </div>
      <div className={styles.identity}>
        <div className={styles.field}>
          <label htmlFor={`${id}-profile`}>{t('notes.ssh_profile')}</label>
          <SelectControl id={`${id}-profile`} aria-required="true" aria-describedby={missingProfile && profiles.length ? `${id}-profile-hint` : undefined}
            showSearch={{optionFilterProp: 'label'}} value={profileAvailable ? profileId : undefined}
            placeholder={t('notes.forward.selectProfile')} disabled={!profiles.length} status={missingProfile ? 'warning' : undefined}
            options={profileOptions} onChange={ssh_profile_id => patch({ssh_profile_id})} />
          {missingProfile && profiles.length > 0 && <p id={`${id}-profile-hint`} className={styles.warning}>{t('notes.forward.profileUnavailable')}</p>}
        </div>
        <div className={styles.field}>
          <label htmlFor={`${id}-name`}>{t('forwards.name')} <span className={styles.optional}>{t('notes.forward.optional')}</span></label>
          <Input id={`${id}-name`} value={draft.name} maxLength={100} placeholder={t('notes.forward.title')}
            onChange={event => patch({name: event.target.value})} />
        </div>
      </div>
      <div className={styles.endpoints}>
        <ForwardEditorFields {...draft} compact idPrefix={id} onChange={patch}
          labels={draft.mode === 'remote' ? {listen: t('notes.forward.sshListener'), bindHost: t('notes.forward.requestBind')} : undefined} />
        {invalidHost && <p className={styles.warning} role="status">{t('notes.forward.invalidAddress')}</p>}
        {draft.mode === 'remote' && <p className={styles.hint}>{t('notes.forward.reverseScope')}</p>}
      </div>
      {profiles.length === 0 && <Alert type="warning" title={t('notes.forward.noProfile')} />}
    </div>
  </NoteForwardDialog>
}

function validPort(port: number | null): port is number {
  return port !== null && Number.isInteger(port) && port >= 1 && port <= 65535
}

function normalizeHost(value: string) {
  const text = value.trim()
  // 正文使用裸 IPv6 地址，展示监听端点时才加方括号和端口。
  const host = text.startsWith('[') && text.endsWith(']') && text.includes(':') ? text.slice(1, -1) : text
  if (/[\s\p{Cc}/\\@?#[\]]/u.test(host) || new TextEncoder().encode(host).length > 255) return
  const address = host.split('%', 1)[0]
  if (host.includes(':') && !URL.canParse('http://[' + address + ']')) return
  return host
}
