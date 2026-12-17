import { Tooltip } from 'antd'
import { AppWindow, PanelsTopLeft, Settings2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HostDesktopTarget, WindowRule } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { WindowPickerDialog } from './WindowPickerDialog'
import { WindowRuleDialog } from './WindowRuleDialog'
import styles from './WindowGroupActions.module.scss'

interface Props {
  gateway: WorkflowElementGateway
  scopeID: string
  name?: string
  target?: HostDesktopTarget
  rule?: WindowRule
  legacy?: boolean
  onTarget: (target: HostDesktopTarget, rule?: WindowRule | null) => void
  onRule: (rule: WindowRule) => void
  onWindowChosen?: () => void
}

export function WindowGroupActions({ gateway, scopeID, name, target, rule, legacy, onTarget, onRule, onWindowChosen }: Props) {
  const { t } = useTranslation()
  const [dialog, setDialog] = useState<{ kind: 'picker' | 'rule'; open: boolean }>()
  const chosen = useRef(false)
  const close = () => setDialog(current => current && { ...current, open: false })
  const afterClose = () => {
    setDialog(current => current?.open ? current : undefined)
    if (chosen.current) {
      chosen.current = false
      onWindowChosen?.()
    }
  }
  const title = target?.host.title || t('desktopWorkflow.elements.untitledWindow')
  const windowLabel = target ? t('desktopWorkflow.windows.changeWindow', { title }) : t('desktopWorkflow.elements.selectWindow')
  const ruleLabel = t('desktopWorkflow.windows.rule')
  const ruleSummary = rule ? [t(`desktopWorkflow.windows.match.${rule.title_match}`), rule.title].filter(Boolean).join(' · ')
    : target ? t('desktopWorkflow.windows.manualRule') : undefined
  return <div className={styles.bar}>
    {target && <Tooltip title={title} classNames={{ root: styles['trigger-tooltip'] }}>
      <span className={styles.identity}><AppWindow size={15} aria-hidden /><span className={styles['window-title']}>{title}</span></span>
    </Tooltip>}
    <div className={styles.actions}>
      <button type="button" className={styles.window} data-empty={!target || undefined} aria-label={windowLabel}
        aria-haspopup="dialog" aria-expanded={dialog?.kind === 'picker' && dialog.open}
        onClick={() => setDialog({ kind: 'picker', open: true })}>
        <PanelsTopLeft size={14} aria-hidden />
        {t(target ? 'desktopWorkflow.windows.changeWindowAction' : 'desktopWorkflow.windows.pickWindow')}
      </button>
      {!legacy && gateway.resolveWindows && <Tooltip title={ruleSummary ? `${ruleLabel} · ${ruleSummary}` : ruleLabel}
        classNames={{ root: styles['trigger-tooltip'] }}>
        <button type="button" className={styles.settings} data-configured={!!rule}
          aria-label={ruleLabel} aria-description={ruleSummary} aria-haspopup="dialog" aria-expanded={dialog?.kind === 'rule' && dialog.open}
          onClick={() => setDialog({ kind: 'rule', open: true })}>
          <Settings2 size={15} aria-hidden />
        </button>
      </Tooltip>}
    </div>
    {dialog?.kind === 'picker' && <WindowPickerDialog open={dialog.open} scopeID={scopeID} context={name} gateway={gateway} target={target}
      updatesCustomRule={!!rule && (rule.title_match !== 'exact' || rule.ignore_case)}
      onChoose={(selected, suggestion) => {
        chosen.current = true
        close()
        onTarget(selected, legacy ? undefined : suggestion ?? null)
      }} onClose={close} afterClose={afterClose} />}
    {dialog?.kind === 'rule' && gateway.resolveWindows && <WindowRuleDialog open={dialog.open} scopeID={scopeID}
      context={target?.host.title || name} resolve={gateway.resolveWindows} target={target} rule={rule}
      onApply={value => { onRule(value); close() }} onClose={close} afterClose={afterClose} />}
  </div>
}
