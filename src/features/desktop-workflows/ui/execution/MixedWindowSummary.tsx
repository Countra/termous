import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Definition, WorkflowElementGateway } from '#entities/desktop-workflow'
import type { WindowResolution, WindowResolveQuery } from '#common/contracts'
import { requiredWindows } from '../../model/windows'
import styles from './RunDialog.module.scss'

export function MixedWindowSummary({ definition, gateway }: { definition: Definition; gateway?: WorkflowElementGateway }) {
  const { t } = useTranslation()
  const groups = requiredWindows(definition)
  const [resolved, setResolved] = useState<WindowResolution[]>([])
  useEffect(() => {
    const queries = requiredWindows(definition).flatMap(({ step }): WindowResolveQuery[] => step.window_rule ? [{ scope_id: step.id, rule: step.window_rule }] : [])
    if (!queries.length || !gateway?.resolveWindows) return
    const controller = new AbortController()
    void gateway.resolveWindows(queries, controller.signal).then(value => {
      if (!controller.signal.aborted) setResolved(value)
    }, () => {
      if (!controller.signal.aborted) setResolved([])
    })
    return () => controller.abort()
  }, [definition, gateway])
  if (!groups.length) return null
  return <div className={styles.windows}>{groups.map(({ step, mode }, index) => {
    const preview = resolved.find(value => value.scope_id === step.id)
    const rule = step.window_rule
    return <div className={styles.window} key={step.id}>
      <div><strong>{step.name || t('desktopWorkflow.windows.groupNumber', { count: index + 1 })}</strong><small>{t(mode === 'window_write' || mode === 'window_control' ? 'desktopWorkflow.windows.readWrite' : 'desktopWorkflow.windows.readOnly')}</small></div>
      <span>{rule ? rule.title || t('desktopWorkflow.windows.anyRuntimeTitle') : t('desktopWorkflow.diagnostics.window_rule_required')}</span>
      {preview && <small>{preview.selected?.target.host.title || t(`desktopWorkflow.windows.status.${preview.state}`, { count: preview.candidates?.length ?? 0 })}</small>}
    </div>
  })}</div>
}
