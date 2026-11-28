import { Tooltip } from 'antd'
import { Lightbulb, Target, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { termousPopupProps } from '#shared/ui'
import styles from './CodingAgentModes.module.scss'

export function CodingAgentModeChip({ mode, disabled, clear }: { mode: 'plan' | 'goal'; disabled: boolean; clear: () => void }) {
  const { t } = useTranslation()
  const label = t(mode === 'plan' ? 'codingAgent.planExit' : 'codingAgent.goalClear')
  const Icon = mode === 'plan' ? Lightbulb : Target
  return <span className={styles['chip-separator']}><Tooltip {...termousPopupProps} title={label}><button type="button" className={styles.chip} data-mode={mode} disabled={disabled} aria-label={label} onClick={clear}>
    <span className={styles['chip-icon']}><Icon className={styles['mode-icon']} size={15} /><X className={styles['clear-icon']} size={13} /></span>
    <span>{mode === 'plan' ? 'Plan' : 'Goal'}</span>
  </button></Tooltip></span>
}
