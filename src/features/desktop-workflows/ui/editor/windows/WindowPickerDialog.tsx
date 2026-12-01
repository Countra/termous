import { Alert, Button, Input, Spin, Tooltip, type InputRef } from 'antd'
import { AppWindow, Check, CircleAlert, PanelsTopLeft, RotateCw, Search, Settings2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hostDesktopTargetKey, type HostDesktopTarget, type WindowRule } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { uiStyles } from '#shared/ui'
import { useElementSources } from '../../../model/elements/useElementSources'
import { workflowError } from '../../../model/messages'
import { WindowDialog } from './WindowDialog'
import styles from './WindowPickerDialog.module.scss'

export function WindowPickerDialog({ open, scopeID, context, gateway, target, updatesCustomRule, onChoose, onClose, afterClose }: {
  open: boolean
  scopeID: string
  context?: string
  gateway: WorkflowElementGateway
  target?: HostDesktopTarget
  updatesCustomRule?: boolean
  onChoose: (target: HostDesktopTarget, rule?: WindowRule) => void
  onClose: () => void
  afterClose: () => void
}) {
  const { t } = useTranslation()
  const label = t('desktopWorkflow.elements.selectWindow')
  const searchLabel = t('desktopWorkflow.windows.searchWindow')
  const untitled = t('desktopWorkflow.elements.untitledWindow')
  const radioName = useId()
  const search = useRef<InputRef>(null)
  const list = useRef<HTMLDivElement>(null)
  const request = useRef<AbortController>(undefined)
  const { sources, error, loading, reload } = useElementSources(gateway, open)
  const bound = target && hostDesktopTargetKey(target)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(bound)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string>()
  useEffect(() => () => request.current?.abort(), [])

  const filter = query.trim().toLocaleLowerCase()
  const titleOf = (source: typeof sources[number]) => source.target.host.title || source.name || untitled
  const counts = new Map<string, number>()
  for (const source of sources) {
    const title = titleOf(source)
    counts.set(title, (counts.get(title) ?? 0) + 1)
  }
  const instances = new Map<string, number>()
  const options = sources.map(source => {
    const title = titleOf(source)
    const instance = (instances.get(title) ?? 0) + 1
    instances.set(title, instance)
    return { key: hostDesktopTargetKey(source.target), title, target: source.target,
      instance: (counts.get(title) ?? 0) > 1 ? t('desktopWorkflow.windows.sameTitleInstance', { count: instance }) : undefined }
  })
  const rows = options.filter(row => !filter || row.title.toLocaleLowerCase().includes(filter))
  const choice = options.find(row => row.key === selected)
  const outsideResults = choice && !rows.some(row => row.key === choice.key)
  const selectionLabel = t(choice ? outsideResults ? 'desktopWorkflow.windows.selectionOutsideSearch' : 'desktopWorkflow.windows.selectedWindow'
    : 'desktopWorkflow.windows.noSelection')
  const listLoading = loading && !rows.length
  const StateIcon = error ? CircleAlert : filter ? Search : AppWindow

  const select = (key: string) => {
    setSelected(key)
    setFailure(undefined)
  }
  const focusResults = () => {
    if (pending || loading || !rows.length) return
    if (rows.length === 1) select(rows[0].key)
    const radio = list.current?.querySelector<HTMLInputElement>('input:checked') ?? list.current?.querySelector<HTMLInputElement>('input')
    radio?.focus()
  }
  const refresh = () => {
    setFailure(undefined)
    reload()
  }
  const clearSearch = () => {
    setQuery('')
    search.current?.focus()
  }

  const cancel = () => {
    request.current?.abort()
    onClose()
  }
  const confirm = async () => {
    if (!open || !choice || loading || error || request.current) return
    if (!gateway.resolveWindows) {
      onChoose(choice.target)
      return
    }
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setFailure(undefined)
    try {
      const [result] = await gateway.resolveWindows([{ scope_id: scopeID, target: choice.target }], controller.signal)
      controller.signal.throwIfAborted()
      if (result?.state !== 'selected' || !result.selected ||
        hostDesktopTargetKey(result.selected.target) !== hostDesktopTargetKey(choice.target)) {
        setFailure(t('desktopWorkflow.targetUnavailable'))
        return
      }
      onChoose(result.selected.target, result.rule)
    } catch (reason) {
      if (!controller.signal.aborted) setFailure(workflowError(reason, t))
    } finally {
      request.current = undefined
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return <WindowDialog open={open} heading={label} context={context} icon={PanelsTopLeft} width={608}
    styles={{ body: { display: 'flex', overflow: 'hidden' } }}
    onCancel={cancel} afterClose={afterClose} afterOpenChange={shown => { if (shown) search.current?.focus() }}
    onOk={() => void confirm()} okText={t('desktopWorkflow.windows.useWindow')}
    okButtonProps={{ disabled: !choice || loading || !!error, loading: pending }}
    footer={(_, { CancelBtn, OkBtn }) => <div className={styles.footer}>
      <div className={styles.summary} data-has-selection={!!choice}>
        <span className={styles['summary-icon']}><AppWindow size={16} aria-hidden /></span>
        <div className={styles['summary-copy']}>
          <small>{selectionLabel}{choice?.instance && ` · ${choice.instance}`}</small>
          {choice && <strong title={choice.title}>{choice.title}</strong>}
        </div>
      </div>
      <div className={styles.actions}><CancelBtn /><OkBtn /></div>
    </div>}>
    <div className={styles.picker}>
      <div className={styles.toolbar}>
        <Input ref={search} value={query} allowClear prefix={<Search size={16} aria-hidden />}
          variant="borderless" className={`${uiStyles['search-input']} ${styles.search}`} disabled={pending}
          aria-label={searchLabel} placeholder={searchLabel} onChange={event => setQuery(event.target.value)}
          onPressEnter={focusResults} />
        <Tooltip title={t('desktopWorkflow.windows.refreshList')}>
          <Button className={styles.refresh} icon={<RotateCw size={15} />} aria-label={t('desktopWorkflow.windows.refreshList')}
            disabled={pending || loading} onClick={refresh} />
        </Tooltip>
      </div>
      {choice && updatesCustomRule && <div className={styles.notice}>
        <Settings2 size={14} aria-hidden />{t('desktopWorkflow.windows.replaceCustomRule')}
      </div>}
      {failure && <Alert className={styles.failure} showIcon type="error" title={failure} />}
      {!!rows.length && <p className={styles.count} aria-live="polite">{t('desktopWorkflow.windows.count', { count: rows.length })}</p>}
      <div className={styles.results} aria-busy={loading}>
        {rows.length ? <div ref={list} role="radiogroup" aria-label={label}>
          {rows.map(row => <label key={row.key} className={styles.row} title={row.title} data-selected={row.key === selected || undefined}>
            <input className={styles.radio} type="radio" name={radioName} value={row.key} checked={row.key === selected}
              disabled={pending || loading} onChange={() => select(row.key)} />
            <span className={styles['row-icon']}><AppWindow size={17} aria-hidden /></span>
            <span className={styles['row-copy']}>
              <strong>{row.title}</strong>
              {(row.instance || row.key === bound) && <small>
                {[row.key === bound ? t('desktopWorkflow.windows.currentWindow') : undefined, row.instance].filter(Boolean).join(' · ')}
              </small>}
            </span>
            {row.key === selected && <span className={styles.check}><Check size={15} aria-hidden /></span>}
          </label>)}
        </div> : <div className={styles.empty}>
          <span className={styles['empty-icon']}>{listLoading ? <Spin size="small" /> : <StateIcon size={22} aria-hidden />}</span>
          <strong role="status">{t(listLoading ? 'desktopWorkflow.windows.loadingWindows' : error ? 'desktopWorkflow.windows.listUnavailable'
            : filter ? 'desktopWorkflow.windows.noSearchResults' : 'desktopWorkflow.elements.noWindows')}</strong>
          {error && <p>{workflowError(error, t)}</p>}
          {!listLoading && (error || filter) && <Button size="small" onClick={error ? refresh : clearSearch}>
            {t(error ? 'app.retry' : 'desktopWorkflow.windows.clearSearch')}
          </Button>}
        </div>}
      </div>
    </div>
  </WindowDialog>
}
