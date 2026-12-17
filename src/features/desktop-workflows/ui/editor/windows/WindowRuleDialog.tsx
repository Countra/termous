import { Alert, Button, Input, Segmented, Spin, Switch } from 'antd'
import { AppWindow, ScanSearch, Settings2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hostDesktopTargetKey, windowTitleMatches, type HostDesktopTarget, type WindowResolution, type WindowRule } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { workflowError } from '../../../model/messages'
import { WindowDialog } from './WindowDialog'
import styles from './WindowGroupActions.module.scss'

export function WindowRuleDialog({ open, scopeID, context, resolve, target, rule, onApply, onClose, afterClose }: {
  open: boolean
  scopeID: string
  context?: string
  resolve: NonNullable<WorkflowElementGateway['resolveWindows']>
  target?: HostDesktopTarget
  rule?: WindowRule
  onApply: (rule: WindowRule) => void
  onClose: () => void
  afterClose: () => void
}) {
  const { t } = useTranslation()
  const patternID = useId()
  const initialTarget = useRef(target).current
  const hadRule = useRef(!!rule).current
  const [draft, setDraft] = useState(rule)
  const [current, setCurrent] = useState<WindowResolution>()
  const [checking, setChecking] = useState(!!initialTarget)
  const [lookupError, setLookupError] = useState<unknown>()
  const [tested, setTested] = useState<WindowResolution>()
  const [error, setError] = useState<unknown>()
  const [pending, setPending] = useState<'test' | 'save'>()
  const request = useRef<AbortController>(undefined)
  useEffect(() => () => request.current?.abort(), [])

  useEffect(() => {
    if (!open || !initialTarget) return
    const controller = new AbortController()
    void resolve([{ scope_id: scopeID, target: initialTarget }], controller.signal).then(([result]) => {
      if (controller.signal.aborted) return
      setCurrent(result)
      if (!hadRule) setDraft(result?.rule)
    }, reason => {
      if (!controller.signal.aborted) setLookupError(reason)
    }).finally(() => {
      if (!controller.signal.aborted) setChecking(false)
    })
    return () => controller.abort()
  }, [hadRule, initialTarget, open, resolve, scopeID])

  const update = (value: WindowRule) => {
    request.current?.abort()
    request.current = undefined
    setPending(undefined)
    setTested(undefined)
    setError(undefined)
    setDraft(value)
  }
  const evaluate = async (action: 'test' | 'save') => {
    if (!draft || request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(action)
    setError(undefined)
    setTested(undefined)
    const value = draft.title_match === 'any' ? { application_id: draft.application_id, title_match: draft.title_match } : draft
    try {
      const [result] = await resolve([{ scope_id: scopeID, rule: value }], controller.signal)
      controller.signal.throwIfAborted()
      if (!result) throw new Error(t('desktopWorkflow.requestFailed'))
      setTested(result)
      if (action === 'save' && result.state !== 'invalid') onApply(value)
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason)
    } finally {
      if (request.current === controller) {
        request.current = undefined
        if (!controller.signal.aborted) setPending(undefined)
      }
    }
  }
  const cancel = () => {
    request.current?.abort()
    onClose()
  }
  const suggested = current?.rule
  const currentApplication = current?.selected?.application
  const matchesApp = !!suggested && suggested.application_id === draft?.application_id
  const canReuseTitle = suggested?.title !== undefined && draft?.title_match === 'exact' && suggested.title !== draft.title
  const outcome = tested?.state
  const candidates = tested?.candidates ?? (tested?.selected ? [tested.selected] : [])

  return <WindowDialog open={open} heading={t('desktopWorkflow.windows.rule')} context={context} icon={Settings2}
    width={722} onCancel={cancel} afterClose={afterClose} onOk={() => void evaluate('save')}
    okText={t('desktopWorkflow.windows.updateRule')}
    okButtonProps={{ disabled: !draft || pending === 'test', loading: pending === 'save' }}
    footer={(_, { CancelBtn, OkBtn }) => <div className={styles['rule-footer']}>
      <Button icon={<ScanSearch size={15} />} disabled={!draft || pending === 'save'} loading={pending === 'test'}
        onClick={() => void evaluate('test')}>{t('desktopWorkflow.windows.test')}</Button>
      <div><CancelBtn /><OkBtn /></div>
    </div>}>
    {draft ? <div className={styles.rules}>
      <div className={styles.application}>
        <span className={styles['window-icon']}><AppWindow size={17} aria-hidden /></span>
        <div className={styles['row-label']}>
          <small>{t('desktopWorkflow.windows.ruleApplication')}</small>
          <strong title={matchesApp ? currentApplication : undefined}>
            {(matchesApp && currentApplication) || t('desktopWorkflow.windows.savedApplication')}
          </strong>
        </div>
        {suggested && !matchesApp && <Button size="small" disabled={pending === 'save'}
          onClick={() => update({ ...draft, application_id: suggested.application_id })}>
          {t('desktopWorkflow.windows.useCurrentApp')}
        </Button>}
      </div>
      <div className={styles['rule-columns']}>
        <div className={styles['rule-fields']}>
          <small>{t('desktopWorkflow.windows.titleMatch')}</small>
          <Segmented<WindowRule['title_match']> block aria-label={t('desktopWorkflow.windows.titleMatch')} value={draft.title_match}
            disabled={pending === 'save'} options={windowTitleMatches.map(value => ({ value, label: t(`desktopWorkflow.windows.match.${value}`) }))}
            onChange={title_match => update({ ...draft, title_match, title: draft.title ?? suggested?.title ?? '' })} />
          {draft.title_match !== 'any' && <>
            <div className={styles['pattern-label']}>
              <label htmlFor={patternID}>{t(`desktopWorkflow.windows.${draft.title_match === 'regex' ? 'titlePattern' : 'titleText'}`)}</label>
              {canReuseTitle && <Button type="link" size="small" disabled={pending === 'save'}
                onClick={() => update({ ...draft, title: suggested.title })}>{t('desktopWorkflow.windows.useCurrentTitle')}</Button>}
            </div>
            <Input id={patternID} className={draft.title_match === 'regex' ? styles.regex : undefined} value={draft.title ?? ''}
              aria-describedby={draft.title_match === 'regex' ? `${patternID}-hint` : undefined}
              status={outcome === 'invalid' ? 'error' : undefined} maxLength={2048} disabled={pending === 'save'}
              onChange={event => update({ ...draft, title: event.target.value })} />
            {draft.title_match === 'regex' && <small id={`${patternID}-hint`}>{t('desktopWorkflow.windows.regexHint')}</small>}
            <label className={styles.switch}>
              {t('desktopWorkflow.windows.ignoreCase')}
              <Switch size="small" aria-label={t('desktopWorkflow.windows.ignoreCase')} disabled={pending === 'save'}
                checked={!!draft.ignore_case} onChange={ignore_case => update({ ...draft, ignore_case })} />
            </label>
          </>}
        </div>
        <section className={styles['rule-results']} aria-label={t('desktopWorkflow.windows.testResults')} aria-busy={!!pending}>
          <header>{t('desktopWorkflow.windows.testResults')}</header>
          <div className={styles.outcome} aria-live="polite">
            {pending ? <div className={styles['test-placeholder']}><Spin size="small" />{t('desktopWorkflow.windows.resolving')}</div>
              : error != null ? <Alert showIcon type="error" title={workflowError(error, t)} />
                : outcome ? <Alert showIcon type={outcome === 'invalid' ? 'error' : tested.selected ? 'success' : 'warning'}
                  title={t(outcome === 'ambiguous' ? 'desktopWorkflow.windows.testAmbiguous' : `desktopWorkflow.windows.status.${outcome}`, { count: candidates.length })} />
                  : <div className={styles['test-placeholder']}><ScanSearch size={21} aria-hidden />{t('desktopWorkflow.windows.testHint')}</div>}
            {!!candidates.length && <ul className={styles.matches}>{candidates.map(candidate => (
              <li key={hostDesktopTargetKey(candidate.target)}>
                <strong title={candidate.target.host.title}>{candidate.target.host.title || t('desktopWorkflow.elements.untitledWindow')}</strong>
                {candidate.application && <small>{candidate.application}</small>}
              </li>
            ))}</ul>}
          </div>
        </section>
      </div>
    </div> : <div className={styles.rules}>
      <div className={styles.empty} role="status">
        {checking ? <Spin size="small" /> : <AppWindow size={22} aria-hidden />}
        {t(checking ? 'desktopWorkflow.windows.resolving' : initialTarget ? 'desktopWorkflow.windows.appUnknown' : 'desktopWorkflow.windows.rulePickFirst')}
      </div>
      {lookupError != null && <Alert showIcon type="error" title={workflowError(lookupError, t)} />}
    </div>}
  </WindowDialog>
}
