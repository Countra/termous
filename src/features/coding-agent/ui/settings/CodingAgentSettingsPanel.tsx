import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { SelectControl } from '#shared/ui'
import { codingAgentEnginePresentation } from '../engines/enginePresentation'
import { CodexSettingsPanel } from './CodexSettingsPanel'
import styles from './CodingAgentSettings.module.scss'

const engineSettingsPanels = { codex: CodexSettingsPanel }
type SettingsEngine = keyof typeof engineSettingsPanels

const engineOptions = (Object.keys(engineSettingsPanels) as SettingsEngine[]).map(value => {
  const { name, Icon } = codingAgentEnginePresentation(value)
  return { value, label: <span className={styles['engine-option']}><Icon size={18} /><span>{name}</span></span> }
})

export function CodingAgentSettingsPanel({ api, onSaved, engineSelectionLocked }: {
  api: CodingAgentGateway
  onSaved?: () => void
  engineSelectionLocked?: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const [engine, setEngine] = useState<SettingsEngine>('codex')
  const SettingsPanel = engineSettingsPanels[engine]

  const selector = <div className={styles['engine-field']}>
    <label htmlFor={id}>{t('codingAgent.engine')}</label>
    <SelectControl<SettingsEngine> id={id} className={styles['engine-select']} value={engine} options={engineOptions}
      disabled={engineSelectionLocked} onChange={setEngine} />
  </div>
  return <SettingsPanel key={engine} api={api} selector={selector} onSaved={onSaved} />
}
