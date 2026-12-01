import { Button } from 'antd'
import { AppWindow, Check, ChevronsDownUp, ChevronsUpDown, CircleDashed, Clock3, Image, LoaderCircle, Send, X } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Definition, Parameter, Run, Step, StepResult } from '#entities/desktop-workflow'
import type { WorkflowMediaGateway, WorkflowReportExpansion } from '../../model/workspace/types'
import type { ImagePreviewSource } from '#shared/ui'
import { DisclosureIcon } from '#shared/ui'
import { workflowError } from '../../model/messages'
import { stepIcons, stepLabel } from '../shared/stepPresentation'
import { runDuration, runTime, runTone } from '../shared/runPresentation'
import { StepActionDetails } from './StepActionDetails'
import { ExecutionImageCard } from './ExecutionImageCard'
import { OCRReportDetails } from './OCRReportDetails'
import styles from './RunStepTimeline.module.scss'

type Expansion = Omit<WorkflowReportExpansion, 'runID'>
interface Props {
  steps: StepResult[]; definition?: Definition; gateway: Pick<WorkflowMediaGateway, 'asset' | 'ocrReport'>; onImage: (source: ImagePreviewSource) => void; active?: boolean
  expansion?: Expansion; onExpansionChange?: (value: Expansion) => void
  windows?: Run['window_targets']
}

function Result({ step, configured, parameters, expanded, onToggle, gateway, onImage, active }: Pick<Props, 'gateway' | 'onImage' | 'active'> & {
  step: StepResult; configured?: Step; parameters: Parameter[]; expanded: boolean; onToggle: () => void
}) {
  const { t } = useTranslation()
  const failed = !!step.error_code || ['failed', 'uncertain', 'timed_out', 'interrupted'].includes(step.state)
  const complete = ['completed', 'accepted', 'assertion_passed'].includes(step.state)
  const executing = ['running', 'dispatching'].includes(step.state)
  const actionDelivery = step.kind === 'element.action' ? step.element?.delivery : undefined
  const delivered = actionDelivery === 'delivered' && !failed
  const StateIcon = failed ? X : delivered ? Send : complete ? Check : executing ? LoaderCircle : CircleDashed
  const Icon = stepIcons[step.kind] ?? CircleDashed
  const windowResult = step.window
  const showForeground = step.kind === 'window.activate' && !!windowResult?.before.state && !!windowResult?.after.state
  return <li className={styles.result} data-tone={delivered ? 'neutral' : runTone(step.state)}>
    <span className={styles.marker}><StateIcon size={14} /></span>
    <div className={styles.card}>
      <button type="button" className={styles.summary} aria-expanded={expanded} onClick={onToggle}>
        <span className={styles.number}>{String(step.index).padStart(2, '0')}</span>
        <span className={styles.identity}>
          <strong>{configured?.name || stepLabel(step.kind, t)}</strong>
          <span className={styles.meta}>
            <span><Icon size={12} />{stepLabel(step.kind, t)}</span>
            <span className={styles.state}>{actionDelivery ? t(`desktopWorkflow.elements.delivery.${actionDelivery}`) :
              t(`desktopWorkflow.states.${step.state}`, { defaultValue: step.state })}</span>
            <span>{runDuration(step.started_at, step.finished_at)}</span>
            {step.asset_id && <Image size={12} aria-label={t('desktopWorkflow.evidence')} />}
          </span>
        </span>
        <DisclosureIcon expanded={expanded} />
      </button>
      {failed && step.error_code && <p className={styles.error}>{workflowError({ code: step.error_code }, t)}</p>}
      {expanded && <div className={styles.details}>
        {windowResult && <>
          {showForeground && <div>{t('desktopWorkflow.windows.foregroundReceipt', {
            before: t(`desktopWorkflow.windows.foreground.${windowResult.before.foreground ? 'active' : 'inactive'}`),
            after: t(`desktopWorkflow.windows.foreground.${windowResult.after.foreground ? 'active' : 'inactive'}`),
          })}</div>}
          {(!showForeground || windowResult.before.state !== windowResult.after.state) && <div>{t('desktopWorkflow.windows.receipt', {
            before: windowResult.before.state ? t(`desktopWorkflow.windows.presentation.${windowResult.before.state}`) : '—',
            after: windowResult.after.state ? t(`desktopWorkflow.windows.presentation.${windowResult.after.state}`) : '—',
          })}</div>}
        </>}
        {active && step.ocr && <OCRReportDetails step={step} gateway={gateway} />}
        {step.element && !actionDelivery && <span>
          {step.element.delivery ? t(`desktopWorkflow.elements.delivery.${step.element.delivery}`) :
            step.element.matched !== undefined ? t(step.element.matched ? 'desktopWorkflow.elements.matched' : 'desktopWorkflow.elements.mismatch') :
              step.element.has_value !== undefined ? t(step.element.has_value ? 'desktopWorkflow.elements.valueRead' : 'desktopWorkflow.elements.noValue') : undefined}
        </span>}
        {configured ? <StepActionDetails step={configured} parameters={parameters} gateway={gateway} onImage={onImage} /> : <p className={styles.hint}>{t('desktopWorkflow.actionDetailsUnavailable')}</p>}
        <dl className={styles.timing}><div><dt>{t('desktopWorkflow.stepOccurrence')}</dt><dd>{step.occurrence || '—'}</dd></div><div><dt>{t('desktopWorkflow.startedAt')}</dt><dd>{runTime(step.started_at)}</dd></div><div><dt>{t('desktopWorkflow.finishedAt')}</dt><dd>{runTime(step.finished_at)}</dd></div></dl>
        {step.asset_id && <div className={styles.evidence}><ExecutionImageCard assetID={step.asset_id} title={t('desktopWorkflow.evidence')} actionLabel={t('desktopWorkflow.viewEvidence')} gateway={gateway} onImage={onImage} /></div>}
        {step.evidence_cleared && <p className={styles.hint}>{t('desktopWorkflow.evidenceCleared')}</p>}
      </div>}
    </div>
  </li>
}

export function RunStepTimeline({ steps, definition, gateway, onImage, expansion, onExpansionChange, active = true, windows }: Props) {
  const { t } = useTranslation()
  const [local, setLocal] = useState<Expansion>({ allExpanded: false, exceptions: [] })
  const { allExpanded, exceptions } = expansion ?? local
  const excluded = new Set(exceptions)
  const change = onExpansionChange ?? setLocal
  const configured = useMemo(() => {
    const map = new Map<string, Step>()
    const visit = (items: Step[]) => { for (const step of items) { map.set(step.id, step); visit(step.steps ?? []); visit(step.else ?? []) } }
    visit(definition?.steps ?? [])
    return map
  }, [definition])
  const expandAll = (expand: boolean) => change({ allExpanded: expand, exceptions: [] })
  const toggle = (key: string) => {
    const next = new Set(exceptions)
    if (next.has(key)) next.delete(key); else next.add(key)
    change({ allExpanded, exceptions: [...next] })
  }
  return <section className={styles.timeline}>
    <header className={styles.header}><h4><Clock3 size={15} />{t('desktopWorkflow.executionChain')}<span>{steps.length}</span></h4><div className={styles.actions}>
      <Button size="small" type="text" icon={<ChevronsUpDown size={13} />} disabled={!steps.length} onClick={() => expandAll(true)}>{t('desktopWorkflow.expandAll')}</Button>
      <Button size="small" type="text" icon={<ChevronsDownUp size={13} />} disabled={!steps.length} onClick={() => expandAll(false)}>{t('desktopWorkflow.collapseAll')}</Button>
    </div></header>
    {steps.length ? <ol className={styles.list}>{steps.map((step, index) => {
      const key = `${step.run_id}:${step.index}`
      const expanded = excluded.has(key) ? !allExpanded : allExpanded
      const candidate = configured.get(step.step_id)
      const window = step.window_scope_id !== steps[index - 1]?.window_scope_id && windows?.find(window => window.scope_id === step.window_scope_id)
      return <Fragment key={key}>
        {window && <li className={styles['window-group']}><AppWindow size={14} aria-hidden />{window.scope_name || window.target?.host?.title || window.rule?.title || t('desktopWorkflow.elements.untitledWindow')}
          {window.scope_name && window.target?.host?.title && <small>{window.target.host.title}</small>}</li>}
        <Result step={step} active={active} configured={candidate?.kind === step.kind ? candidate : undefined} parameters={definition?.parameters ?? []} expanded={expanded} onToggle={() => toggle(key)} gateway={gateway} onImage={onImage} />
      </Fragment>
    })}</ol> : <p className={styles.hint}>{t('desktopWorkflow.noStepResults')}</p>}
  </section>
}
