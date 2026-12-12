import { Button, Input } from 'antd'
import { ChevronLeft, Folders, Search, Settings2 } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandBindingList, CommandContextInput, CommandTemplateInfo } from '#entities/command-dispatch'
import type { Session } from '#entities/session'
import { TermousApiError } from '#shared/api'
import { selectedRoutes, templateAvailability, templateRequests } from '../model/commandTemplates'
import { useCommandDispatchRuntime } from '../runtime/commandDispatchContext'
import { environmentManager, managerInput, sameEnvironmentVersion } from './environment/catalog'
import { ManagementChoice } from './environment/ManagementChoice'
import styles from './CommandEnvironmentMenu.module.scss'

export interface TemplateActions {
  profileLabel: (profileId: string) => string
  applyBatch: (requests: CommandContextInput[]) => Promise<void>
}

interface Props extends TemplateActions {
  targets: Session[]
  busy: boolean
  setBusy: (busy: boolean) => void
  onBack: () => void
  onManage: () => void
}

export function CommandTemplateOptions({ targets, busy, setBusy, applyBatch, profileLabel, onBack, onManage }: Props) {
  const { t } = useTranslation()
  const { api } = useCommandDispatchRuntime()
  const [templates, setTemplates] = useState<CommandTemplateInfo[]>()
  const [routes, setRoutes] = useState<Record<string, string>>()
  const [query, setQuery] = useState('')
  const [review, setReview] = useState<{ template: CommandTemplateInfo; snapshot: CommandBindingList; routes?: Record<string, string> }>()
  const selected = review?.template
  const [keep, setKeep] = useState(false)
  const [retryTemplateId, setRetryTemplateId] = useState('')
  const [failure, setFailure] = useState('')
  const [refresh, setRefresh] = useState(0)
  const requests = useRef(new Map<string, string>())
  const catalogSignal = useRef<AbortSignal>(undefined)
  const pending = useRef(false)
  const single = targets.length === 1
  const selection = JSON.stringify({ profiles: [...new Set(targets.map(item => item.ssh_profile_id))], sessionIds: targets.map(item => item.id) })
  const changed = useEffectEvent(() => {
    if (busy) pending.current = true
    else setRefresh(value => value + 1)
  })
  useEffect(() => {
    if (busy || !pending.current) return
    pending.current = false
    setRefresh(value => value + 1)
  }, [busy])
  useEffect(() => {
    const controller = new AbortController()
    catalogSignal.current = controller.signal
    setTemplates(undefined)
    setReview(undefined)
    const unsubscribe = api.subscribeEnvironmentChanges?.(() => changed())
    return () => { unsubscribe?.(); controller.abort() }
  }, [api, selection])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const { profiles, sessionIds } = JSON.parse(selection)
    void api.environmentCatalog(profiles, { signal, sessionIds }).then(result => {
      if (signal.aborted) return
      setRoutes(result.route_tokens)
      setTemplates(result.templates)
      setFailure(previous => previous === 'catalogFailed' ? '' : previous)
    }).catch(error => {
      if (!signal.aborted) setFailure(error instanceof TermousApiError && error.status === 409 ? 'changed' : 'catalogFailed')
    })
    return () => controller.abort()
  }, [api, selection, refresh])

  const confirm = selected && templateAvailability(selected, targets)
  const stale = !!selected && (!sameEnvironmentVersion(selected, templates?.find(item => item.id === selected.id)) ||
    confirm?.missing.some(id => routes?.[id] !== review.routes?.[id]))

  async function apply(template: CommandTemplateInfo) {
    const { missing, reason } = templateAvailability(template, targets)
    const signal = catalogSignal.current
    if (busy || reason || stale || !signal || signal.aborted) return
    setBusy(true)
    setFailure('')
    let saved = false
    try {
      let bindings = template.bindings
      if (missing.length && !review) {
        // 命令台目录只含当前目标，接管却影响整个模板。确认前固定完整快照，不能提交时再换成最新凭据。
        const current = await api.templateBindings(template.id)
        if (signal.aborted) return
        const existing = new Map(current.items.map(item => [item.ssh_profile_id, item]))
        if (current.revision !== template.revision || missing.some(id => existing.has(id)) ||
          template.bindings.some(item => {
            const link = existing.get(item.ssh_profile_id)
            return link?.id !== item.id || link.revision !== item.revision || link.route_changed
          })) {
          throw new TermousApiError('模板关联已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409)
        }
        setReview({ template, snapshot: current, routes })
        setKeep(false)
        return
      }
      if (missing.length && review) {
        // 单目标补齐后若应用失败，或未收到关联回执，刷新仍可在当前列表选择原模板。
        setRetryTemplateId(template.id)
        const result = await api.changeTemplateBindings(template.id, {
          expected_revision: review.snapshot.revision, impact_token: review.snapshot.impact_token, add: missing,
          route_tokens: selectedRoutes(review.routes, missing), ...managerInput(template, keep),
        })
        if (signal.aborted) return
        bindings = result.items
        saved = true
        const ownership = template.ownership && !keep ? { ...template.ownership, managed_by_user: true } : template.ownership
        setTemplates(old => old?.map(item => item.id === template.id ? { ...template, bindings, ownership, revision: result.revision } : item))
        setReview(undefined)
      }
      await applyBatch(templateRequests(targets, bindings, requests.current))
    } catch (error) {
      if (signal.aborted) return
      if (saved) setFailure('linkedNotApplied')
      else if (error instanceof TermousApiError && [404, 409].includes(error.status)) {
        setFailure('changed')
        setReview(undefined)
        setRefresh(value => value + 1)
      } else if (missing.length) {
        setFailure(review ? 'linkFailed' : 'catalogFailed')
        setReview(undefined)
        setTemplates(undefined)
      } else setFailure('switchFailed')
    } finally { setBusy(false) }
  }

  const matches = templates?.filter(item => (!single || !item.bindings.length || item.id === retryTemplateId)
    && [item.name, item.cwd, item.shell, ...item.variable_names].some(text => text?.toLowerCase().includes(query.trim().toLowerCase())))
  return <>
    <div className={styles.heading}>
      {selected || single ? <button type="button" disabled={busy} onClick={() => {
        setFailure('')
        if (selected) setReview(undefined)
        else onBack()
      }}><ChevronLeft size={14} />{t('app.back')}</button> : t('commandDispatch.environment.templates')}
      <button type="button" disabled={busy} onClick={onManage}><Settings2 size={14} aria-hidden="true" />{t('commandDispatch.environment.manage')}</button>
    </div>
    {failure && <div role="alert" className={styles.error}>{t(`commandDispatch.environment.${failure}`)}
      {!templates && <Button size="small" type="link" onClick={() => { setFailure(''); setRefresh(value => value + 1) }}>
        {t(failure === 'linkFailed' ? 'app.reload' : 'app.retry')}
      </Button>}
    </div>}
    {selected && confirm ? <div className={styles.confirm}>
      <strong>{selected.name}</strong>
      <small>{[selected.shell, selected.cwd, selected.variable_names.join(', ')].filter(Boolean).join(' · ')}</small>
      <span>{t('commandDispatch.environment.confirmLink')}</span>
      <ul>{confirm.missing.map(id => <li key={id}>{profileLabel(id)}</li>)}</ul>
      <ManagementChoice item={selected} keep={keep} disabled={busy} onChange={setKeep} />
      {!keep && environmentManager(selected) !== 'user' && review.snapshot.items.length > 0 && <>
        <span>{t('commandEnvironmentManager.takeOverImpact', { count: review.snapshot.items.length })}</span>
        <details>
          <summary>{t('commandEnvironmentManager.linkedProfiles', { count: review.snapshot.items.length })}</summary>
          <ul>{review.snapshot.items.map(link => <li key={link.id}>{profileLabel(link.ssh_profile_id)}</li>)}</ul>
        </details>
      </>}
      {stale && <div role="alert" className={styles.error}>{t('commandDispatch.environment.changed')}</div>}
      <Button type="primary" size="small" loading={busy} disabled={!!confirm.reason || stale}
        onClick={() => void apply(selected)}>{t('commandDispatch.environment.linkApply')}</Button>
    </div> : <>
      {templates && (single || templates.length > 5 || query) && <Input allowClear size="small" prefix={<Search size={13} />}
        aria-label={t('commandDispatch.environment.search')} placeholder={t('commandDispatch.environment.search')}
        value={query} onChange={event => setQuery(event.target.value)} />}
      <div className={styles.list}>
        {!templates && !failure && <div className={styles.notice}>{t('commandDispatch.environment.loading')}</div>}
        {matches?.length === 0 && <div className={styles.notice}>{t(query ? 'commandDispatch.environment.noMatch' : 'commandDispatch.environment.noTemplates')}</div>}
        {matches?.map(item => {
          const { missing, total, reason } = templateAvailability(item, targets)
          const origin = item.ownership && item.ownership.source !== 'user' && t(`commandEnvironmentManager.sources.${item.ownership.source}`)
          const detail = [origin, item.shell, item.cwd, item.variable_names.join(', ')].filter(Boolean).join(' · ')
          return <button key={item.id} type="button" className={styles.option} disabled={busy || !!reason}
            title={[item.name, detail].filter(Boolean).join('\n')} onClick={() => void apply(item)}>
            <Folders size={15} aria-hidden="true" />
            <span><strong>{item.name}</strong>{detail && <small>{detail}</small>}</span>
            <em>{reason ? t(`commandDispatch.environment.${reason}`)
              : t('commandDispatch.environment.linked', { count: total - missing.length, total })}</em>
          </button>
        })}
      </div>
    </>}
  </>
}
