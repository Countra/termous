import { Alert, App, Button, Modal, Spin } from 'antd'
import { ArrowLeft, Download, History, Info, LockKeyhole, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkflowHistoryCommand } from '#common/contracts'
import type { Version, VersionHistory } from '#entities/desktop-workflow'
import { modalSurfaceStyles } from '#shared/ui'
import type { WorkflowHistoryState } from '../../model/history/WorkflowHistoryController'
import { HistoryVersionList } from './HistoryVersionList'
import { WorkflowVersionDetails } from './WorkflowVersionDetails'
import styles from './WorkflowHistoryDialog.module.scss'

interface Props {
  state: WorkflowHistoryState
  dirty: boolean
  busy: boolean
  onCommand: (command: WorkflowHistoryCommand) => Promise<void>
  onExport?: (version: Version) => void
  exportBusy?: boolean
}

const actionErrors: Record<string, string> = {
  desktop_workflow_version_in_use: 'desktopWorkflow.versionHistory.versionInUse',
  desktop_workflow_revision_conflict: 'desktopWorkflow.versionHistory.conflict',
  desktop_workflow_history_references_unavailable: 'desktopWorkflow.versionHistory.referencesUnavailable',
}

function RetentionStatus({ page }: { page: VersionHistory }) {
  const { t } = useTranslation()
  const { history_count: count, history_limit: limit, protected_count: protectedCount } = page
  const excess = limit !== null && count > limit
  const protectedOverLimit = limit !== null && protectedCount !== null && protectedCount > limit
  return <div className={styles.retention} role="status">
    {limit !== null && <span>{t('desktopWorkflow.versionHistory.limit', { limit })}</span>}
    {protectedCount === null ? <span><Info size={13} aria-hidden />{t('desktopWorkflow.versionHistory.referencesUnavailable')}</span>
      : protectedCount > 0 && <span><LockKeyhole size={13} aria-hidden />{t('desktopWorkflow.versionHistory.protectedCount', { count: protectedCount })}</span>}
    {excess && protectedCount !== null && <span>{t(protectedOverLimit ? 'desktopWorkflow.versionHistory.protectedOverLimit' : 'desktopWorkflow.versionHistory.trimPending')}</span>}
  </div>
}

export function WorkflowHistoryDialog({ state, dirty, busy, onCommand, onExport, exportBusy }: Props) {
  const { t } = useTranslation()
  const { modal } = App.useApp()
  const { id, page, detail, selected, pending, loading, pageError, detailError, actionError, reloadRequired } = state
  const [checked, setChecked] = useState<number[]>([])
  const [detailsOpen, setDetailsOpen] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const detailScroll = useRef<HTMLDivElement>(null)
  const confirmation = useRef<ReturnType<typeof modal.confirm> | undefined>(undefined)
  const focusDestination = useRef<'list' | 'details' | undefined>(undefined)
  useEffect(() => () => confirmation.current?.destroy(), [])
  useEffect(() => {
    if (detailScroll.current) detailScroll.current.scrollTop = 0
  }, [selected])
  useEffect(() => {
    if (!focusDestination.current) return
    const selector = focusDestination.current === 'details' ? '[data-history-detail]' : 'button[data-version][aria-current="true"]'
    content.current?.querySelector<HTMLElement>(selector)?.focus()
    focusDestination.current = undefined
  }, [detailsOpen, selected])

  const locked = busy || !!pending || !!reloadRequired
  const pageLocked = locked || loading === 'page' || !!pageError
  const checkedOnPage = page?.protected_count == null
    ? [] : page.items.filter(item => !item.protected && checked.includes(item.number)).map(item => item.number)
  const checkedCount = checkedOnPage.length
  const current = page?.current.number === selected
  const protectedVersion = page?.items.some(item => item.number === selected && item.protected) ?? false
  const canDelete = !checkedCount && !current && !protectedVersion && page?.protected_count != null
  const refresh = () => {
    setChecked([])
    void onCommand({ kind: 'refresh', id })
  }
  const chooseVersion = (version: number) => {
    if (window.matchMedia?.('(width < 680px)').matches) focusDestination.current = 'details'
    setDetailsOpen(true)
    void onCommand({ kind: 'select', id, version })
  }
  const clearSelection = () => {
    const selectPage = content.current?.querySelector<HTMLInputElement>('[data-history-select-page] input')
    const target = selectPage?.getClientRects().length ? selectPage : content.current?.querySelector<HTMLElement>('[data-history-detail]')
    target?.focus({ preventScroll: true })
    setChecked([])
  }
  const confirm = (options: Parameters<typeof modal.confirm>[0]) => {
    if (confirmation.current) return
    confirmation.current = modal.confirm({ ...options, afterClose: () => {
      confirmation.current = undefined
      options.afterClose?.()
    } })
  }
  const remove = (versions: number[]) => {
    if (!page || !versions.length) return
    const items = page.items.filter(item => versions.includes(item.number))
    if (items.length !== versions.length) return
    let confirmed = false
    confirm({
      centered: true,
      width: 456,
      icon: null,
      classNames: { root: modalSurfaceStyles.root, container: styles['delete-confirmation'] },
      title: <span className={styles['delete-heading']}>
        <span className={styles['delete-icon']}><Trash2 size={18} aria-hidden /></span>
        {t('desktopWorkflow.versionHistory.deleteTitle', { count: items.length })}
      </span>,
      content: <>
        <ul className={styles['delete-versions']} data-history-delete-targets
          aria-label={t('desktopWorkflow.versionHistory.deleteTargets')} tabIndex={items.length > 3 ? 0 : undefined}>
          {items.map(item => <li key={item.number}>
            <strong>v{item.number}</strong>
            <span title={item.name}>{item.name || t('desktopWorkflow.versionHistory.untitled')}</span>
          </li>)}
        </ul>
        <p className={styles['delete-hint']}>{t('desktopWorkflow.versionHistory.deleteHint')}</p>
      </>,
      focusable: { autoFocusButton: 'cancel' },
      cancelText: t('app.cancel'),
      okText: t('desktopWorkflow.versionHistory.delete'),
      okButtonProps: { danger: true },
      onOk: async () => {
        await onCommand({ kind: 'delete', id, revision: page.current.number, versions })
        confirmed = true
        setChecked([])
      },
      afterClose: () => {
        if (!confirmed) return
        const row = content.current?.querySelector<HTMLElement>('button[data-version][aria-current="true"]:enabled')
        const target = row?.getClientRects().length ? row : content.current?.querySelector<HTMLElement>('[data-history-detail]')
        target?.focus()
      },
    })
  }
  const restore = () => {
    if (!page || !detail) return
    confirm({
      title: t('desktopWorkflow.versionHistory.restoreTitle', { version: detail.number }),
      content: t(dirty ? 'desktopWorkflow.versionHistory.restoreDirty' : 'desktopWorkflow.versionHistory.restoreHint'),
      okText: t('desktopWorkflow.restore'),
      onOk: () => onCommand({ kind: 'restore', id, revision: page.current.number, version: detail.number }),
    })
  }
  const reload = () => {
    const run = () => onCommand({ kind: 'reload', id })
    if (!dirty) { void run(); return }
    confirm({
      title: t('desktopWorkflow.versionHistory.reloadTitle'),
      content: t('desktopWorkflow.versionHistory.reloadDirty'),
      focusable: { autoFocusButton: 'cancel' },
      okText: t('desktopWorkflow.versionHistory.reload'),
      onOk: run,
    })
  }
  const footer = reloadRequired ? <div className={styles['footer-content']}>
    <span>{t('desktopWorkflow.versionHistory.reloadRequired')}</span>
    <Button type="primary" disabled={busy} loading={pending === 'reload'} onClick={reload}>
      {t('desktopWorkflow.versionHistory.reload')}
    </Button>
  </div> : page && <div className={styles['footer-content']}>
    {(page.history_limit != null || page.protected_count !== 0) && <RetentionStatus page={page} />}
    {!!checkedCount && <div className={styles['selection-actions']}>
      <strong role="status">{t('desktopWorkflow.versionHistory.selectionCount', { count: checkedCount })}</strong>
      <Button type="text" size="small" disabled={pageLocked} onClick={clearSelection}>{t('desktopWorkflow.versionHistory.clearSelection')}</Button>
      <Button danger disabled={pageLocked} loading={pending === 'delete'}
        icon={<Trash2 size={14} aria-hidden />} onClick={() => remove(checkedOnPage)}>
        {t('desktopWorkflow.versionHistory.deleteSelection')}
      </Button>
    </div>}
  </div>

  return <Modal open centered width={886} destroyOnHidden mask={{ closable: false }} keyboard={!pending} closable={!pending}
    focusable={{ focusTriggerAfterClose: false }}
    classNames={{ root: modalSurfaceStyles.root, container: styles.dialog, body: styles.body, header: styles.header, footer: styles.footer }}
    title={<div className={styles.title}>
      <span className={styles['title-icon']}><History size={17} aria-hidden /></span>
      <div><strong>{t('desktopWorkflow.history')}</strong><span title={state.name}>{state.name}</span></div>
    </div>}
    footer={footer || null} onCancel={() => void onCommand({ kind: 'close', id })}>
    {page && (pageError || actionError) && <div className={styles.notice}>
      <Alert type="warning" showIcon
        title={t(pageError ? 'desktopWorkflow.versionHistory.loadFailed' : actionErrors[actionError?.code ?? ''] ?? 'desktopWorkflow.versionHistory.actionFailed')}
        action={pageError && <Button size="small" onClick={refresh}>{t('app.retry')}</Button>} />
    </div>}
    <div className={styles.layout} ref={content} data-workflow-history data-detail={detailsOpen || undefined}>
      {page ? <>
        <HistoryVersionList page={page} pageNumber={state.pageNumber} selected={selected} checked={checkedOnPage}
          disabled={pageLocked} loading={loading === 'page'} onCheck={setChecked} onSelect={chooseVersion} onRefresh={refresh}
          onPage={direction => { setChecked([]); setDetailsOpen(false); void onCommand({ kind: 'page', id, direction }) }} />
        <section className={styles.detail} data-history-detail tabIndex={-1}
          aria-label={t('desktopWorkflow.versionHistory.details')} aria-busy={loading === 'detail' || undefined}>
          <header className={styles['compact-header']}>
            <Button type="text" size="small" icon={<ArrowLeft size={15} aria-hidden />} onClick={() => {
              focusDestination.current = 'list'
              setDetailsOpen(false)
            }}>{t('desktopWorkflow.versionHistory.back')}</Button>
          </header>
          <div className={styles['detail-scroll']} ref={detailScroll}>
            {detail ? <WorkflowVersionDetails value={detail} current={current} protectedVersion={protectedVersion} />
              : <div className={styles.status} role="status">
                {detailError ? <><p>{t('desktopWorkflow.versionHistory.detailFailed')}</p><Button size="small" onClick={refresh}>{t('app.retry')}</Button></>
                  : <Spin size="small" aria-label={t('desktopWorkflow.versionHistory.loading')} />}
              </div>}
          </div>
          {detail && !reloadRequired && <div className={styles['detail-actions']}>
            {canDelete && <Button type="text" danger disabled={pageLocked} icon={<Trash2 size={15} aria-hidden />} onClick={() => remove([detail.number])}>
              {t('desktopWorkflow.versionHistory.delete')}
            </Button>}
            <div className={styles['main-actions']}>
              {onExport && <Button disabled={pageLocked || exportBusy} icon={<Download size={15} aria-hidden />} onClick={() => onExport(detail)}>
                {t('desktopWorkflow.exchange.export')}
              </Button>}
              {!current && <Button type="primary" disabled={pageLocked} loading={pending === 'restore'} icon={<RotateCcw size={15} aria-hidden />} onClick={restore}>
                {t('desktopWorkflow.restore')}
              </Button>}
            </div>
          </div>}
        </section>
      </> : <div className={styles.status} role="status">
        {pageError ? <><p>{t('desktopWorkflow.versionHistory.loadFailed')}</p><Button size="small" onClick={refresh}>{t('app.retry')}</Button></>
          : <Spin aria-label={t('desktopWorkflow.versionHistory.loading')} />}
      </div>}
    </div>
  </Modal>
}
