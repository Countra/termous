import { Alert, Button, Select } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hostDesktopTargetKey, type HostDesktopTarget, type WindowResolution, type WindowResolveQuery, type WorkflowWindowTarget } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { elementSourceOptions, type useElementSources } from '../../model/elements/useElementSources'
import { workflowError } from '../../model/messages'
import { windowSelectionFor, type requiredWindows } from '../../model/windows'
import styles from './RunDialog.module.scss'

export function WindowRunSelection({ groups, gateway, windows, selection, preferred, explicit, disabled, onChange }: {
  groups: ReturnType<typeof requiredWindows>
  gateway?: WorkflowElementGateway
  windows: ReturnType<typeof useElementSources>
  selection?: WorkflowWindowTarget[]
  preferred?: Record<string, HostDesktopTarget>
  explicit?: Record<string, HostDesktopTarget>
  disabled: boolean
  onChange: (value: WorkflowWindowTarget[]) => void
}) {
  const { t } = useTranslation()
  const [resolved, setResolved] = useState<WindowResolution[]>([])
  const [resolving, setResolving] = useState(false)
  const [error, setError] = useState<unknown>()
  const [attempt, setAttempt] = useState(0)
  const touched = useRef(new Set<string>())
  const queries = groups.flatMap(({ step }): WindowResolveQuery[] => {
    if (step.window_rule) return [{ scope_id: step.id, rule: step.window_rule, preferred: windowSelectionFor(preferred, step.id) }]
    const target = windowSelectionFor(explicit, step.id)
    return target ? [{ scope_id: step.id, target }] : []
  })
  const queryKey = JSON.stringify(queries)
  const latest = useRef({ selection, onChange, disabled, queries })
  latest.current = { selection, onChange, disabled, queries }
  useEffect(() => {
    const pending = latest.current.queries
    if (!gateway?.resolveWindows || !pending.length) return
    const controller = new AbortController()
    setResolving(true)
    setError(undefined)
    void gateway.resolveWindows(pending, controller.signal).then(result => {
      if (controller.signal.aborted || latest.current.disabled) return
      setResolved(result)
      const fixed = latest.current.selection?.filter(item => touched.current.has(item.scope_id)) ?? []
      const defaults = result.flatMap(window => window.selected && !touched.current.has(window.scope_id)
        ? [{ scope_id: window.scope_id, target: window.selected.target, ...(window.state !== 'selected' ? { match_rule: true } : {}) }] : [])
      const next = [...fixed, ...defaults]
      if (JSON.stringify(latest.current.selection ?? []) !== JSON.stringify(next)) latest.current.onChange(next)
    }, reason => {
      if (!controller.signal.aborted) setError(reason)
    }).finally(() => { if (!controller.signal.aborted) setResolving(false) })
    return () => controller.abort()
  }, [attempt, gateway, queryKey])
  const items = elementSourceOptions(windows.sources, t('desktopWorkflow.elements.untitledWindow'))
  return <div className={styles.windows}>
    {groups.map(({ step, mode }, index) => {
      const current = selection?.find(target => target.scope_id === step.id)
      const result = resolved.find(value => value.scope_id === step.id)
      const key = current ? hostDesktopTargetKey(current.target) : undefined
      const label = step.name || t('desktopWorkflow.windows.groupNumber', { count: index + 1 })
      const available = key && items.some(item => item.value === key)
      return <div className={styles.window} key={step.id}>
        <div><strong>{label}</strong><small>{t(mode === 'window_write' ? 'desktopWorkflow.windows.readWrite' : 'desktopWorkflow.windows.readOnly')}</small></div>
        <Select aria-label={label} showSearch optionFilterProp="label" placeholder={t('desktopWorkflow.elements.selectWindow')}
          loading={windows.loading || resolving && !current} disabled={disabled} value={key} options={items}
          onSelect={key => {
            const source = windows.sources.find(item => hostDesktopTargetKey(item.target) === key)
            if (!source) return
            touched.current.add(step.id)
            onChange([...(latest.current.selection ?? []).filter(item => item.scope_id !== step.id), { scope_id: step.id, target: source.target }])
          }} />
        {current && !available && !windows.loading && <small role="status">{t('desktopWorkflow.targetUnavailable')}</small>}
        {!current && result && <small role="status">{t(`desktopWorkflow.windows.status.${result.state}`, { count: result.candidates?.length ?? 0 })}</small>}
      </div>
    })}
    {!groups.length && <Alert type="warning" title={t('desktopWorkflow.diagnostics.window_scope_steps_required')} />}
    {(error || windows.error) && <Alert type="error" title={workflowError(error || windows.error, t)} />}
    <Button size="small" type="link" disabled={disabled || windows.loading || resolving} onClick={() => {
      windows.reload()
      setAttempt(value => value + 1)
    }}>{t('desktopWorkflow.windows.refreshList')}</Button>
  </div>
}
