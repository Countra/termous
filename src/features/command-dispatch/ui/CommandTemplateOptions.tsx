import { Button, Input } from 'antd'
import { ChevronLeft, Folders, Search, Settings2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandContextInput, CommandTemplateInfo } from '#entities/command-dispatch'
import type { Session } from '#entities/session'
import { TermousApiError } from '#shared/api'
import { selectedRoutes, templateAvailability, templateRequests } from '../model/commandTemplates'
import { useCommandDispatchRuntime } from '../runtime/commandDispatchContext'
import styles from './CommandEnvironmentMenu.module.scss'

export interface TemplateActions {
  resolveTitle: (session: Session) => string
  applyBatch: (requests: CommandContextInput[]) => Promise<void>
}

interface Props extends TemplateActions {
  targets: Session[]
  busy: boolean
  setBusy: (busy: boolean) => void
  onBack: () => void
  onManage: () => void
}

export function CommandTemplateOptions({ targets, busy, setBusy, applyBatch, resolveTitle, onBack, onManage }: Props) {
  const { t } = useTranslation()
  const { api } = useCommandDispatchRuntime()
  const [templates, setTemplates] = useState<CommandTemplateInfo[]>()
  const [routes, setRoutes] = useState<Record<string, string>>()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<CommandTemplateInfo>()
  const [retryTemplateId, setRetryTemplateId] = useState('')
  const [failure, setFailure] = useState('')
  const [refresh, setRefresh] = useState(0)
  const requests = useRef(new Map<string, string>())
  const catalogSignal = useRef<AbortSignal>(undefined)
  const single = targets.length === 1
  const selection = JSON.stringify({ profiles: [...new Set(targets.map(item => item.ssh_profile_id))], sessionIds: targets.map(item => item.id) })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    catalogSignal.current = signal
    setTemplates(undefined)
    const { profiles, sessionIds } = JSON.parse(selection)
    void api.environmentCatalog(profiles, { signal, sessionIds }).then(result => {
      if (signal.aborted) return
      setRoutes(result.route_tokens)
      setTemplates(result.templates)
    }).catch(error => {
      if (!signal.aborted) setFailure(error instanceof TermousApiError && error.status === 409 ? 'changed' : 'catalogFailed')
    })
    return () => controller.abort()
  }, [api, selection, refresh])

  async function apply(template: CommandTemplateInfo) {
    const { missing, reason } = templateAvailability(template, targets)
    const signal = catalogSignal.current
    if (busy || reason || !signal || signal.aborted) return
    if (missing.length && !selected) {
      setSelected(template)
      setFailure('')
      return
    }
    setBusy(true)
    setFailure('')
    let saved = false
    try {
      let bindings = template.bindings
      if (missing.length) {
        // 单目标补齐后若应用失败，或未收到关联回执，刷新仍可在当前列表选择原模板。
        setRetryTemplateId(template.id)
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
        const result = await api.changeTemplateBindings(template.id, {
          expected_revision: current.revision, impact_token: current.impact_token, add: missing,
          route_tokens: selectedRoutes(routes, missing),
        })
        if (signal.aborted) return
        bindings = result.items
        saved = true
        setTemplates(old => old?.map(item => item.id === template.id ? { ...template, bindings } : item))
        setSelected(undefined)
      }
      await applyBatch(templateRequests(targets, bindings, requests.current))
    } catch (error) {
      if (signal.aborted) return
      if (saved) setFailure('linkedNotApplied')
      else if (error instanceof TermousApiError && [404, 409].includes(error.status)) {
        setFailure('changed')
        setSelected(undefined)
        setRefresh(value => value + 1)
      } else if (missing.length) {
        setFailure('linkFailed')
        setSelected(undefined)
        setTemplates(undefined)
      } else setFailure('switchFailed')
    } finally { setBusy(false) }
  }

  const matches = templates?.filter(item => (!single || !item.bindings.length || item.id === retryTemplateId)
    && [item.name, item.cwd, item.shell, ...item.variable_names].some(text => text?.toLowerCase().includes(query.trim().toLowerCase())))
  const confirm = selected && templateAvailability(selected, targets)
  return <>
    <div className={styles.heading}>
      {selected || single ? <button type="button" disabled={busy} onClick={() => {
        setFailure('')
        if (selected) setSelected(undefined)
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
      <ul>{confirm.missing.map(id => {
        const target = targets.find(item => item.ssh_profile_id === id)!
        return <li key={id}>{resolveTitle(target)}</li>
      })}</ul>
      <Button type="primary" size="small" loading={busy} disabled={!!confirm.reason}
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
          const detail = [item.shell, item.cwd, item.variable_names.join(', ')].filter(Boolean).join(' · ')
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
