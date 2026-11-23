import {Alert, Input, Modal} from 'antd'
import {useId, useState} from 'react'
import {useTranslation} from 'react-i18next'
import type {NoteForwardSpec, NoteResource} from '#entities/note'
import {ForwardEditorFields} from '#features/forwards'
import {SelectControl} from '#shared/ui'
import styles from './Notes.module.scss'

export function NoteForwardForm({value, resources, close, save}: {
  value?: NoteForwardSpec; resources: NoteResource[]; close: () => void; save: (spec: NoteForwardSpec) => void
}) {
  const {t} = useTranslation()
  const id = useId()
  const [draft, setDraft] = useState(() => ({
    version: 1 as const, mode: value?.mode ?? 'local', name: value?.name ?? '',
    ssh_profile_id: value?.ssh_profile_id ?? '', bind_host: value?.bind_host ?? '127.0.0.1',
    bind_port: value?.bind_port ?? null, target_host: value?.target_host ?? '127.0.0.1',
    target_port: value?.target_port ?? null, scheme: value?.scheme, path: value?.path,
  }))
  const patch = (fields: Partial<typeof draft>) => setDraft(current => ({...current, ...fields}))
  const profiles = resources.filter(resource => resource.kind === 'ssh_profile')
  const templates = resources.flatMap(resource => resource.forwardRoute ? [{id: resource.id, label: resource.label, config: resource.forwardRoute}] : [])
  const path = draft.path?.trim()
  const invalidPath = draft.mode === 'local' && !!draft.scheme && !!path &&
    (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//') || /[\\\p{Cc}]/u.test(path) ||
      /%(?![a-f\d]{2})/i.test(path))
  const valid = profiles.some(profile => profile.id === draft.ssh_profile_id) && validPort(draft.bind_port) &&
    (draft.mode === 'dynamic' || draft.target_host.trim() !== '' && validPort(draft.target_port)) && !invalidPath
  function submit() {
    if (!valid) return
    save({
      version: 1, mode: draft.mode, name: draft.name.trim(), ssh_profile_id: draft.ssh_profile_id,
      bind_host: draft.bind_host.trim() || '127.0.0.1', bind_port: draft.bind_port!,
      ...(draft.mode !== 'dynamic' ? {target_host: draft.target_host.trim(), target_port: draft.target_port!} : {}),
      ...(draft.mode === 'local' && draft.scheme ? {scheme: draft.scheme, path: path || '/'} : {}),
    })
  }
  return <Modal open title={t('notes.forward.title')} onCancel={close} onOk={submit}
    okText={t(value ? 'notes.save' : 'notes.forward.insert')} cancelText={t('notes.cancel')} okButtonProps={{disabled: !valid}}>
    <div className={styles['forward-form']}>
      {!value && templates.length > 0 && <label>{t('notes.forward.template')}
        <SelectControl value={null} placeholder={t('notes.forward.chooseTemplate')} showSearch={{optionFilterProp: 'label'}}
          options={templates.map(item => ({value: item.id, label: item.label}))} onChange={key => {
            const item = templates.find(template => template.id === key)
            if (!item) return
            const config = item.config
            patch({mode: config.mode, ssh_profile_id: config.ssh_profile_id, bind_host: config.bind_host, bind_port: config.bind_port,
              target_host: config.target_host ?? '', target_port: config.target_port ?? null})
          }} />
      </label>}
      <label>{t('notes.name')}<Input value={draft.name} maxLength={100} onChange={event => patch({name: event.target.value})} /></label>
      <label>{t('notes.ssh_profile')}
        <SelectControl showSearch={{optionFilterProp: 'label'}} value={draft.ssh_profile_id || undefined}
          options={profiles.map(profile => ({value: profile.id, label: profile.label}))}
          onChange={ssh_profile_id => patch({ssh_profile_id})} />
      </label>
      <label>{t('notes.forward.mode')}<SelectControl value={draft.mode} onChange={mode => patch({mode})} options={(['local', 'remote', 'dynamic'] as const)
        .map(mode => ({value: mode, label: t(`notes.forward.${mode}`)}))} /></label>
      <ForwardEditorFields {...draft} compact idPrefix={id} onChange={patch}
        labels={draft.mode === 'remote' ? {bindHost: t('notes.forward.requestBind')} : undefined} />
      {draft.mode === 'local' && <details className={styles['editor-properties']} open={draft.scheme ? true : undefined}>
        <summary>{t('notes.forward.accessPath')}</summary>
        <div className={styles.pair}>
          <label>{t('notes.scheme')}<SelectControl<'' | 'http' | 'https'> value={draft.scheme ?? ''} onChange={scheme => patch({scheme: scheme || undefined})}
            options={[{value: '', label: t('notes.noLink')}, {value: 'http', label: 'http'}, {value: 'https', label: 'https'}]} /></label>
          {draft.scheme && <label>{t('notes.path')}<Input placeholder="/" value={draft.path} status={invalidPath ? 'error' : undefined}
            onChange={event => patch({path: event.target.value})} /></label>}
        </div>
      </details>}
      {profiles.length === 0 && <Alert type="warning" title={t('notes.forward.noProfile')} />}
    </div>
  </Modal>
}

function validPort(port: number | null): port is number {
  return port !== null && Number.isInteger(port) && port >= 1 && port <= 65535
}
