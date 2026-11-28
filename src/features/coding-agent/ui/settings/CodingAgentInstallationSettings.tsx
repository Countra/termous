import { useId, useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { getTermousBridge } from '#shared/bridge'
import { SelectControl } from '#shared/ui'
import { resolveInstallation, useCodingAgentInstallations } from '../../model/useCodingAgentInstallations'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentInstallationSettings({ api, savedExecutable, savedDetection, executable, installationId, disabled, change }: {
  api: CodingAgentGateway
  savedExecutable: string
  savedDetection: ReturnType<typeof useCodingAgentInstallations>
  executable: string
  installationId: string
  disabled: boolean
  change: (executable: string, installationId: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [requestedPath, setRequestedPath] = useState<string>()
  const [pickerError, setPickerError] = useState('')
  // 未保存的路径仅在用户主动检测后执行，编辑期间保留标准安装的选择。
  const usingSavedPath = executable === savedExecutable
  const probingDraft = !usingSavedPath && executable === requestedPath
  const draftDetection = useCodingAgentInstallations(api, requestedPath ?? '', probingDraft)
  const detection = probingDraft ? draftDetection : savedDetection
  const current = usingSavedPath || probingDraft
  const files = getTermousBridge()?.files
  const valueForInstallation = (id: string) => `installation:${id}`
  const selection = installationId ? valueForInstallation(installationId) : executable ? 'explicit' : 'automatic'
  const options = [{ value: 'automatic', label: t('codingAgent.automaticInstallation'), disabled: false }]
  if (executable) options.push({ value: 'explicit', label: t('codingAgent.installationKind.selected'), disabled: false })
  const { installations } = detection
  const resolved = current && installations ? resolveInstallation(installations, executable, installationId) : undefined
  const unavailable = current && installations && !resolved?.available
  for (const item of installations ?? []) {
    // 指定程序由路径字段保存。只展示仍在使用的旧版显式安装 ID。
    if (item.kind === 'selected' && item.id !== installationId) continue
    options.push({ value: valueForInstallation(item.id),
      label: `${t(`codingAgent.installationKind.${item.kind}`, { defaultValue: item.kind })} · ${item.path}`,
      disabled: !item.available })
  }
  if (installationId && !options.some(option => option.value === selection)) {
    options.push({ value: selection, label: t('codingAgent.savedInstallation'), disabled: true })
  }
  async function pickExecutable() {
    setPickerError('')
    try {
      const paths = await files?.pickFiles()
      if (paths?.[0]) {
        setRequestedPath(undefined)
        change(paths[0], '')
      }
    } catch (error) {
      setPickerError(error instanceof Error ? error.message : String(error))
    }
  }
  return <section className={styles.section}>
    <p className={styles.hint}>{t('codingAgent.installationHint')}</p>
    <div className={styles.panel}>
      <div className={styles['numeric-row']}>
        <div className={styles['field-heading']}><label htmlFor={`${id}-installation`}>{t('codingAgent.installationSource')}</label></div>
        <SelectControl id={`${id}-installation`} options={options} value={selection} disabled={disabled}
          onChange={value => {
            if (value === 'automatic') change('', '')
            else if (value === 'explicit') change(executable, '')
            else {
              const selected = installations?.find(item => valueForInstallation(item.id) === value)
              if (!selected?.available) return
              change(selected.kind === 'selected' ? executable : '', selected.id)
            }
            setRequestedPath(undefined)
          }} />
      </div>
      <div className={styles['numeric-row']}>
        <div className={styles['field-heading']}><label htmlFor={`${id}-executable`}>{t('codingAgent.executable')}</label></div>
        <Input id={`${id}-executable`} value={executable} disabled={disabled} allowClear placeholder={t('codingAgent.optionalPath')}
          onChange={event => { setRequestedPath(undefined); change(event.target.value, '') }}
          suffix={files && <Button type="text" size="small" disabled={disabled} aria-label={t('codingAgent.selectExecutable')} icon={<FolderOpen size={15} />} onClick={() => void pickExecutable()} />} />
      </div>
    </div>
    <div className={styles['field-actions']}>
      <Button icon={<RefreshCw size={14} />} size="small" loading={current && detection.loading} disabled={disabled}
        onClick={() => {
          if (usingSavedPath) savedDetection.refresh()
          else if (probingDraft) draftDetection.refresh()
          else setRequestedPath(executable)
        }}>{t('codingAgent.detect')}</Button>
    </div>
    {detection.error && <Alert type="warning" showIcon title={detection.error} />}
    {unavailable && <Alert type={installationId || executable ? 'warning' : 'info'} showIcon
      title={resolved?.error || t(installationId || executable ? 'codingAgent.installationUnavailable' : 'codingAgent.notFound')} />}
    {pickerError && <Alert type="warning" showIcon title={pickerError} />}
  </section>
}
