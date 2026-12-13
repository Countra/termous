import { useRef, useState } from 'react'
import { Button, Checkbox, Collapse, Form, Input, Modal, Select, Switch } from 'antd'
import { FolderOpen, FolderTree, HardDrive, Play, Plus, Save, Settings2, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { projectFileAccessProfile } from '#entities/file-access-profile'
import type { FileAccessProfile } from '#entities/file-access-profile'
import type { MountInput, MountProfile } from '#entities/mount'
import { getTermousBridge } from '#shared/bridge'
import { customSelectStyles, EditorModeContext } from '#shared/ui'
import type { MountWorkspaceProps } from '../model/types'
import styles from './Mounts.module.scss'
import { MountDirectoryPicker } from './MountDirectoryPicker'
import { validMountSource } from '../model/sourcePath'
import { MountAdvancedOptions } from './MountAdvancedOptions'

interface Props extends Pick<MountWorkspaceProps, 'environment' | 'fileProfiles' | 'hosts' | 'browseUrl'> {
  quick?: { profileId: string; path: string; save: boolean; onSaveChange: (save: boolean) => void }
  profile?: MountProfile
  temporary: boolean
  busy: boolean
  onClose: () => void
  onSubmit: (input: MountInput) => void
  onError: (error: unknown) => void
}

function suggestedMountName(source: FileAccessProfile) {
  const prefix = 'Termous - '
  const sourceName = source.name.replace(/[<>:"/\\|?*,=\p{Cc}]/gu, ' ').replace(/\s+/gu, ' ').trim() || source.id
  let name = prefix
  for (const character of sourceName) {
    if (name.length + character.length > 80) break
    name += character
  }
  return name.trimEnd()
}

export function MountEditor({ profile, temporary, quick, browseUrl, environment, fileProfiles, hosts, busy, onClose, onSubmit, onError }: Props) {
  const { t } = useTranslation()
  const platform = environment?.platform ?? ''
  const [form] = Form.useForm<MountInput>()
  const [picking, setPicking] = useState(false)
  const [browsePath, setBrowsePath] = useState<string>()
  const [confirmDirectory, setConfirmDirectory] = useState(false)
  const quickSource = fileProfiles.find(item => item.id === quick?.profileId)
  const nameEdited = useRef(false)
  const defaults: MountInput = {
    name: profile?.name ?? (quickSource ? suggestedMountName(quickSource) : ''), description: profile?.description ?? '',
    file_profile_id: profile?.file_profile_id ?? quick?.profileId ?? '',
    ...(environment?.source_path_supported ? { source_path: profile?.source_path || quick?.path || '/' } : {}), target_os: platform,
    mount_point: profile?.target_os === platform ? profile.mount_point : '',
    volume_name: profile?.volume_name ?? '', read_only: profile?.read_only ?? false,
    case_sensitive: profile?.target_os === platform ? profile.case_sensitive : platform !== 'windows',
    attribute_ttl_seconds: profile?.attribute_ttl_seconds ?? 5,
    development_mode: profile?.development_mode ?? false,
    directory_ttl_seconds: profile?.directory_ttl_seconds ?? 60,
    metadata_concurrency: profile?.metadata_concurrency ?? 0,
    auto_start: profile?.auto_start ?? false,
  }
  const groups = [...hosts, { id: '', name: t('mounts.unassigned') }].map((host) => ({
    label: host.name,
    options: fileProfiles.filter((item) => (item.host_id ?? '') === host.id).map((item) => {
      const projection = projectFileAccessProfile(item)
      return { value: item.id, label: `${item.name} · ${projection.technology.label}`, title: projection.endpoint ?? item.name }
    }),
  })).filter((group) => group.options.length > 0)
  const selected = Form.useWatch('file_profile_id', form)
  const name = Form.useWatch('name', form)
  const source = fileProfiles.find((item) => item.id === selected)
  const summary = source ? projectFileAccessProfile(source).endpoint : undefined
  const selectSource = (value: string) => {
    if (environment?.source_path_supported) {
      // 换源时不能把原来的子目录静默扩大到整个文件配置。
      const previous = form.getFieldValue('source_path') || '/'
      const restored = value === profile?.file_profile_id
      const confirm = !restored && (confirmDirectory || previous !== '/' || (profile?.source_path || '/') !== '/')
      setConfirmDirectory(confirm)
      form.setFieldValue('source_path', restored ? profile.source_path || '/' : confirm ? '' : '/')
    }
    if (profile || nameEdited.current) return
    const nextSource = fileProfiles.find((item) => item.id === value)
    if (nextSource) form.setFieldValue('name', suggestedMountName(nextSource))
  }
  const canPick = platform !== 'windows' && Boolean(getTermousBridge()?.files)
  const pick = async () => {
    setPicking(true)
    try {
      const selected = await getTermousBridge()?.files?.pickDirectory()
      if (selected?.[0]) form.setFieldValue('mount_point', selected[0])
    } catch (error) { onError(error) } finally { setPicking(false) }
  }
  return (
    <Modal open centered width={640}
      title={temporary ? <span className={styles['editor-title']}><span className={styles['editor-title-icon']} aria-hidden="true"><Play size={17} /></span>{t(quick ? 'mounts.mountDirectory' : 'mounts.temporary')}</span>
        : <EditorModeContext mode={profile ? 'edit' : 'create'} label={t(profile ? 'app.edit' : 'app.add')}
          title={<span className={styles['editor-profile-title']}>{name?.trim() || profile?.name || t('mounts.configuration')}</span>} />}
      className={styles.editor} rootClassName="termous-modal-root" destroyOnHidden
      mask={{ closable: !busy }} keyboard={!busy} closable={!busy}
      onCancel={() => { if (!busy) onClose() }}
      footer={<div className={styles['editor-footer']}>
        {quick && <Checkbox className={styles['save-option']} disabled={busy} checked={quick.save} onChange={event => quick.onSaveChange(event.target.checked)}>{t('mounts.alsoSave')}</Checkbox>}
        <Button disabled={busy} onClick={onClose}>{t('app.cancel')}</Button>
        <Button type="primary" icon={temporary ? <Play size={15} /> : profile ? <Save size={15} /> : <Plus size={15} />}
          loading={busy} onClick={() => form.submit()}>{t(temporary ? 'mounts.start' : profile ? 'app.save' : 'app.create')}</Button>
      </div>}>
      <Form form={form} layout="vertical" requiredMark={false} className={styles['editor-form']}
        initialValues={defaults} onFinish={value => onSubmit({
          ...defaults, ...value, target_os: platform, expected_updated_at: profile?.updated_at,
          ...(environment?.source_path_supported ? { source_path: value.source_path || '/' } : {}),
        })}>
        <section className={styles['editor-section']}>
          <div className={styles['editor-section-heading']}><span className={styles['editor-section-icon']}><FolderTree size={15} aria-hidden="true" /></span><h3>{t('mounts.sourceSection')}</h3></div>
          <Form.Item name="file_profile_id" label={t('mounts.source')} rules={[{ required: true, message: t('mounts.sourceRequired') }]} extra={summary ? <span className={styles['source-endpoint']}>{summary}</span> : undefined}>
            <Select showSearch={{ optionFilterProp: 'label' }} options={groups} placeholder={t('mounts.sourceRequired')} disabled={busy || !!quick} autoFocus={!quick} onChange={selectSource}
              className={`${customSelectStyles.select} termous-select`}
              classNames={{ popup: { root: `${customSelectStyles['select-popup']} termous-select-popup` } }} />
          </Form.Item>
          {environment?.source_path_supported && <Form.Item name="source_path" label={t('mounts.sourceDirectory')}
            tooltip={quick ? undefined : t(confirmDirectory ? 'mounts.confirmSourceDirectory' : 'mounts.sourceHint')}
            rules={[{ validator: async (_, value?: string) => {
              if (confirmDirectory && !value) throw new Error(t('mounts.confirmSourceDirectory'))
              if (!validMountSource(value || '')) throw new Error(t('mounts.states.source_invalid'))
            } }]}>
            <Input className={styles['path-input']} aria-label={t('mounts.sourceDirectory')} placeholder={confirmDirectory ? t('mounts.confirmSourceDirectory') : '/'}
              allowClear={!quick} readOnly={!!quick} disabled={!source || busy}
              suffix={!quick && environment.browse_supported && browseUrl ? (
                <Button type="text" size="small" icon={<FolderOpen size={15} />} aria-label={t('mounts.browseDirectory')}
                  disabled={!source || busy} onClick={() => setBrowsePath(form.getFieldValue('source_path') || '/')}>
                  {t('mounts.browse')}
                </Button>
              ) : null} />
          </Form.Item>}
          <Form.Item name="name" label={t('mounts.name')} rules={[{ required: true, whitespace: true, max: 80, message: t('mounts.nameRequired') }]}>
            <Input maxLength={80} disabled={busy} placeholder={t('mounts.namePlaceholder')} onChange={() => { nameEdited.current = true }} />
          </Form.Item>
        </section>

        <section className={styles['editor-section']}>
          <div className={styles['editor-section-heading']}><span className={styles['editor-section-icon']}><HardDrive size={15} aria-hidden="true" /></span><h3>{t('mounts.locationSection')}</h3></div>
          <Form.Item label={t(platform === 'windows' ? 'mounts.drive' : 'mounts.directory')} htmlFor="mount_point" required>
            <div className={styles.location}>
              <Form.Item name="mount_point" noStyle rules={[{ required: true, message: t('mounts.locationRequired') }]}>
                {platform === 'windows' ? <Select options={(environment?.free_drives ?? []).map((value) => ({ value, label: value }))} placeholder={t('mounts.locationRequired')} disabled={busy}
                  className={`${customSelectStyles.select} termous-select`}
                  classNames={{ popup: { root: `${customSelectStyles['select-popup']} termous-select-popup` } }} />
                  : <Input className={styles['path-input']} placeholder="/path/to/empty-directory" disabled={busy}
                    suffix={canPick ? (
                      <Button type="text" size="small" icon={<FolderOpen size={15} />} aria-label={t('mounts.chooseDirectory')}
                        disabled={busy} loading={picking} onClick={() => void pick()}>{t('mounts.browse')}</Button>
                    ) : null} />}
              </Form.Item>
            </div>
          </Form.Item>
          <p className={styles['location-hint']}>{t(platform === 'windows' ? 'mounts.locationHintDrive' : 'mounts.locationHint')}</p>
          <div className={styles.switches}>
            <div className={styles['switch-row']}><span>{t('mounts.readOnly')}</span><Form.Item name="read_only" valuePropName="checked" noStyle><Switch aria-label={t('mounts.readOnly')} disabled={busy} /></Form.Item></div>
            {!temporary ? <div className={styles['switch-row']}><span>{t('mounts.autoStart')}<small>{t('mounts.autoStartHint')}</small></span><Form.Item name="auto_start" valuePropName="checked" noStyle><Switch aria-label={t('mounts.autoStart')} disabled={busy} /></Form.Item></div> : null}
          </div>
        </section>

        <section className={styles['editor-section']}>
          <div className={styles['editor-section-heading']}><span className={styles['editor-section-icon']}><Settings2 size={15} aria-hidden="true" /></span><h3>{t('mounts.detailsSection')}</h3></div>
          <Form.Item name="description" label={t('mounts.description')} rules={[{
            validator: async (_, value: string | undefined) => {
              if (value && new TextEncoder().encode(value.trim()).byteLength > 1024) {
                throw new Error(t('mounts.descriptionTooLong'))
              }
            },
          }]}><Input.TextArea rows={2} maxLength={1024} disabled={busy} /></Form.Item>
          <Collapse bordered={false} expandIconPlacement="end" className={styles['advanced-collapse']}
            items={[{ key: 'advanced', label: <span className={styles['advanced-label']}><SlidersHorizontal size={15} aria-hidden="true" />{t('mounts.advanced')}</span>, children: <MountAdvancedOptions busy={busy} /> }]} />
        </section>
        {profile ? <p className={styles['editor-note']}>{t(platform === 'windows' ? 'mounts.nextStartOnlyDrive' : 'mounts.nextStartOnly')}</p> : null}
      </Form>
      {browsePath && source && browseUrl && <MountDirectoryPicker key={source.id} profileId={source.id} initialPath={browsePath}
        browseUrl={browseUrl} onClose={() => setBrowsePath(undefined)} onSelect={path => {
          form.setFieldValue('source_path', path)
          setBrowsePath(undefined)
        }} />}
    </Modal>
  )
}
