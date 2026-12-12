import { Button, Modal, Spin } from 'antd'
import { ChevronDown, ChevronLeft, Folders, HardDrive, Plus, RefreshCw, SearchX, SquareTerminal } from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  CommandBindingList,
  CommandEnvironmentCatalog,
  CommandEnvironmentPreset,
  CommandPresetInput,
  CommandTemplateInfo,
  CommandTemplateInput,
} from '#entities/command-dispatch'
import { TermousApiError } from '#shared/api'
import { ActionDropdown, ConfirmDialog, modalSurfaceStyles, uiStyles, WorkspaceEmptyState } from '#shared/ui'
import { useCommandDispatchRuntime } from '../../runtime/commandDispatchContext'
import { selectedRoutes } from '../../model/commandTemplates'
import { entryBindings, entryKey, filterCatalog, initialFilters, profileDirectory, sameEnvironmentVersion,
  type CommandEnvironmentDirectory, type Entry, type EntryKind, type Platform } from './catalog'
import { EnvironmentCatalog } from './EnvironmentCatalog'
import { EnvironmentForm, type EditorSeed } from './EnvironmentForm'
import { EnvironmentPreview } from './EnvironmentPreview'
import { TemplateBindingsPanel } from './TemplateBindingsPanel'
import { TemplateImpactDialog } from './TemplateImpactDialog'
import dialog from '../EnvironmentDialog.module.scss'
import styles from './Manager.module.scss'

export type { CommandEnvironmentDirectory } from './catalog'

interface Props {
  directory: CommandEnvironmentDirectory
  initialProfileId?: string
  initialPresetId?: string
  onClose: () => void
}

type Panel = ({ form: EditorSeed } | { template: CommandTemplateInfo; snapshot: CommandBindingList }) &
  { routes?: CommandEnvironmentCatalog['route_tokens'] }
type Impact = { template: CommandTemplateInfo; snapshot: CommandBindingList; update?: CommandTemplateInput; platforms?: Platform[] }

export function CommandEnvironmentManager({ directory, initialProfileId, initialPresetId, onClose }: Props) {
  const { t } = useTranslation()
  const { api: currentApi } = useCommandDispatchRuntime()
  // 编辑草稿和确认快照只属于打开窗口时的 Core，切换网关后不向新网关提交旧数据。
  const [api] = useState(currentApi)
  useEffect(() => {
    if (api !== currentApi) onClose()
  }, [api, currentApi, onClose])
  const [refresh, setRefresh] = useState(0)
  const [catalogState, setCatalogState] = useState<{
    refresh: number
    catalog?: CommandEnvironmentCatalog
    failed?: boolean
  }>()
  const catalog = catalogState?.catalog
  const loading = catalogState?.refresh !== refresh
  const failed = !loading && catalogState?.failed
  const [filters, setFilters] = useState(() => initialFilters(initialProfileId))
  const [key, setKey] = useState('')
  const [showDetail, setShowDetail] = useState(!!initialPresetId)
  const [createOpen, setCreateOpen] = useState(false)
  const createButton = useRef<HTMLButtonElement>(null)
  const [panel, setPanel] = useState<Panel>()
  const [impact, setImpact] = useState<Impact>()
  const [deleting, setDeleting] = useState<CommandEnvironmentPreset>()
  const [takeover, setTakeover] = useState<{ item: Entry; snapshot?: CommandBindingList }>()
  const [discard, setDiscard] = useState<'close' | 'cancel'>()
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const readOnly = busy || loading || !!failed
  const running = useRef(false)
  const { hostAssets, sshAccessProfiles, sessions, localHostId, groups } = directory
  const profiles = useMemo(() => profileDirectory({ hostAssets, sshAccessProfiles, sessions, localHostId, groups }),
    [hostAssets, sshAccessProfiles, sessions, localHostId, groups])
  const { items, counts } = useMemo(() => filterCatalog(catalog ?? { templates: [], presets: [] }, profiles, filters),
    [catalog, profiles, filters])
  const selected = items.find(item => key ? entryKey(item) === key
    : initialPresetId && entryBindings(item).some(binding => binding.id === initialPresetId)) ?? items[0]
  const empty = catalog && !catalog.templates.length && !catalog.presets.length
  const original = panel && ('form' in panel ? panel.form.original : panel.template)
  // 创建人改名等变化可能使条目不再匹配搜索，编辑冲突只依据完整目录中的真实版本。
  const stale = !!original && !sameEnvironmentVersion(original, ('bindings' in original ? catalog?.templates : catalog?.presets)
    ?.find(item => item.id === original.id))
  const changed = useEffectEvent(() => {
    if (selected) setKey(entryKey(selected))
    setRefresh(value => value + 1)
  })

  useEffect(() => api.subscribeEnvironmentChanges?.(() => changed()), [api])

  useEffect(() => {
    if (api !== currentApi) return
    const controller = new AbortController()
    const { signal } = controller
    // 仅复用当前网关的目录，刷新失败时保留上一次结果供浏览。
    void api.environmentCatalog(undefined, { signal }).then(result => {
      if (!signal.aborted) setCatalogState({ refresh, catalog: result })
    }).catch(() => {
      if (!signal.aborted) setCatalogState(previous => ({
        refresh, failed: true, catalog: previous?.catalog,
      }))
    })
    return () => controller.abort()
  }, [api, currentApi, refresh])

  if (api !== currentApi) return null

  function reload() {
    setCreateOpen(false)
    setFailure('')
    setRefresh(value => value + 1)
  }

  function cancel(close: boolean) {
    setPanel(undefined)
    setDirty(false)
    setFailure('')
    setDiscard(undefined)
    if (close) onClose()
  }

  function leave(action: 'cancel' | 'close') {
    if (running.current || impact || deleting || discard || takeover) return
    if (dirty) setDiscard(action)
    else cancel(action === 'close')
  }

  function saved(id?: string, resetFilters = false) {
    cancel(false)
    setShowDetail(!!id)
    if (id) setKey(id)
    if (resetFilters) setFilters(initialFilters())
    reload()
  }

  async function run(operation: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setFailure('')
    try {
      await operation()
    } catch (error) {
      if (error instanceof TermousApiError && error.details?.reason === 'reserved_variable') {
        setFailure(t('commandDispatch.environment.reservedVariable', { variable: error.details.variable }))
      } else {
        const conflict = error instanceof TermousApiError && [404, 409].includes(error.status)
        setFailure(t(conflict ? 'commandEnvironmentManager.stale' : 'commandEnvironmentManager.failed'))
      }
    } finally {
      setBusy(false)
      running.current = false
    }
  }

  function change(changed: boolean) {
    setDirty(changed)
    setFailure('')
  }

  function dismissCreateMenu(event: KeyboardEvent<HTMLElement>) {
    if (!createOpen || event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.stopPropagation()
    setCreateOpen(false)
    createButton.current?.focus({ preventScroll: true })
  }

  function create(kind: EntryKind) {
    setFailure('')
    setPanel({ form: { kind, profileId: filters.profile || undefined }, routes: catalog?.route_tokens })
  }

  async function edit(kind: EntryKind, copy: boolean) {
    if (!selected) return
    const source = 'bindings' in selected ? await api.environmentTemplate(selected.id) : await api.environmentPreset(selected.id)
    if (source.id !== selected.id || source.revision !== selected.revision
      || ('ssh_profile_id' in selected && (!('ssh_profile_id' in source) || selected.ssh_profile_id !== source.ssh_profile_id))) {
      setFailure(t('commandEnvironmentManager.stale'))
      return
    }
    const profileId = kind === 'preset' && 'ssh_profile_id' in selected ? selected.ssh_profile_id : filters.profile || undefined
    setPanel({ form: { kind, profileId, source, original: copy ? undefined : selected }, routes: catalog?.route_tokens })
  }

  async function inspect(template: CommandTemplateInfo, action: 'remove' | 'bindings' | 'takeover' | { update: CommandTemplateInput; platforms: Platform[] }) {
    // 保存或删除前按本次确认的关联快照提交，避免误改其他窗口刚建立的关联。
    const snapshot = await api.templateBindings(template.id)
    if (snapshot.revision !== template.revision) {
      setFailure(t('commandEnvironmentManager.stale'))
      return
    }
    if (action === 'bindings') setPanel({ template, snapshot, routes: catalog?.route_tokens })
    else if (action === 'takeover') setTakeover({ item: template, snapshot })
    else setImpact({ template, snapshot, ...(action === 'remove' ? {} : action) })
  }

  async function save(input: CommandTemplateInput | CommandPresetInput, platforms: Platform[]) {
    if (!panel || !('form' in panel)) return
    const original = panel.form.original
    if ('ssh_profile_id' in input) {
      const route = panel.routes?.[input.ssh_profile_id]
      if (!original && !route) {
        setFailure(t('commandEnvironmentManager.stale'))
        return
      }
      const preset = original
        ? await api.updateEnvironmentPreset(original.id, { ...input, expected_revision: original.revision })
        : await api.createEnvironmentPreset({ ...input, route_confirmation: route })
      saved('preset:' + preset.id, !original)
    } else if (original && 'bindings' in original) {
      await inspect(original, { update: input, platforms })
    } else {
      const template = await api.saveEnvironmentTemplate('', {
        ...input, route_tokens: selectedRoutes(panel.routes, input.ssh_profile_ids),
      })
      saved('template:' + template.id, true)
    }
  }

  function detail() {
    if (panel && 'form' in panel) return <EnvironmentForm seed={panel.form} profiles={profiles} busy={busy} dirty={dirty} stale={stale}
      onCancel={() => leave('cancel')} onChange={change} onSave={(input, platforms) => void run(() => save(input, platforms))} />
    if (panel) return <TemplateBindingsPanel template={panel.template} snapshot={panel.snapshot} profiles={profiles} stale={stale}
      busy={busy} onCancel={() => leave('cancel')} onChange={change} onSave={input => void run(async () => {
        await api.changeTemplateBindings(panel.template.id, {
          ...input, route_tokens: selectedRoutes(panel.routes, input.add),
        })
        saved(entryKey(panel.template))
      })} />
    if (selected) return <EnvironmentPreview item={selected} profiles={profiles} busy={readOnly}
      onEdit={(kind, copy) => void run(() => edit(kind, copy))}
      onBindings={item => void run(() => inspect(item, 'bindings'))}
      onTakeOver={() => 'bindings' in selected ? void run(() => inspect(selected, 'takeover')) : setTakeover({ item: selected })}
      onDelete={() => 'bindings' in selected ? void run(() => inspect(selected, 'remove')) : setDeleting(selected)} />
    return <WorkspaceEmptyState className={styles.placeholder} icon={<SearchX size={20} />} title={t('commandEnvironmentManager.noMatch')}
      action={<Button onClick={() => setFilters(initialFilters())}>{t('hosts.clearFilters')}</Button>} />
  }

  return <Modal open centered width={980} className={dialog.dialog + ' ' + styles.dialog} rootClassName={modalSurfaceStyles.root}
    title={<div className={dialog.header}>
      <span className={dialog.symbol}><SquareTerminal size={18} aria-hidden="true" /></span>
      <span className={styles.title}>{t('commandEnvironmentManager.title')}</span>
      {failed && catalog
        ? <span role="alert" className={styles['refresh-error']} title={t('commandEnvironmentManager.refreshFailed')}>
          {t('commandEnvironmentManager.refreshFailed')}
        </span>
        : <small className={styles.local}><HardDrive size={13} />{t('commandEnvironmentManager.local')}</small>}
      {!panel && <div className={styles.tools}>
        <Button className={styles.refresh} icon={<RefreshCw size={15} />} aria-label={t('app.reload')} title={t('app.reload')}
          aria-busy={loading} aria-disabled={busy || loading} disabled={busy}
          onClick={() => {
            if (loading) return
            if (selected && !failed) setKey(entryKey(selected))
            reload()
          }} />
        {!empty && <ActionDropdown placement="bottomRight" disabled={readOnly}
          open={createOpen && !readOnly} onOpenChange={setCreateOpen} menu={{ onKeyDown: dismissCreateMenu, items: [
          { key: 'template', icon: <Folders size={16} />, onClick: () => create('template'),
            label: <span className={styles.choice}>
              {t('commandEnvironmentManager.newTemplate')}
              <small aria-hidden="true">{t('commandEnvironmentManager.templateHint')}</small>
            </span> },
          { key: 'preset', icon: <SquareTerminal size={16} />, disabled: !profiles.size, onClick: () => create('preset'),
            label: <span className={styles.choice}>
              {t('commandEnvironmentManager.newPreset')}
              <small aria-hidden="true">{t(profiles.size ? 'commandEnvironmentManager.presetHint' : 'commandEnvironmentManager.noProfiles')}</small>
            </span> },
        ] }}>
          <Button ref={createButton} className={`${uiStyles['secondary-button']} ${styles.create}`} disabled={readOnly}
            aria-haspopup="menu" aria-expanded={createOpen && !readOnly} onKeyDown={dismissCreateMenu}
            icon={<Plus size={15} aria-hidden="true" />}>
            <span>{t('commandEnvironmentManager.create')}</span>
            <ChevronDown className={styles.chevron} size={13} aria-hidden="true" />
          </Button>
        </ActionDropdown>}
      </div>}
    </div>}
    footer={null} closable={!busy} keyboard={!busy && !impact && !discard && !deleting && !takeover}
    mask={{ closable: false }} onCancel={() => leave('close')}>
    {failed && !catalog ? <WorkspaceEmptyState className={styles.placeholder} tone="danger" title={t('commandEnvironmentManager.loadFailed')}
      icon={<Folders size={20} />} action={<Button onClick={reload}>{t('app.retry')}</Button>} />
      : !catalog ? <div className={styles.loading} role="status">
        <Spin size="small" />{t('commandEnvironmentManager.loading')}
      </div>
      : empty && !panel ? <section className={styles.empty}>
        <h3>{t('commandEnvironmentManager.empty')}</h3>
        <p>{t('commandEnvironmentManager.startHint')}</p>
        <div>
          <button type="button" disabled={readOnly} onClick={() => create('template')}>
            <Folders size={20} /><strong>{t('commandEnvironmentManager.newTemplate')}</strong>
            <span>{t('commandEnvironmentManager.templateHint')}</span>
          </button>
          <button type="button" disabled={readOnly || !profiles.size} onClick={() => create('preset')}>
            <SquareTerminal size={20} /><strong>{t('commandEnvironmentManager.newPreset')}</strong>
            <span>{t(profiles.size ? 'commandEnvironmentManager.presetHint' : 'commandEnvironmentManager.noProfiles')}</span>
          </button>
        </div>
      </section>
      : <div className={styles.workspace} data-detail={!!panel || (showDetail && !!selected)} data-blank={!panel && !selected} aria-busy={busy || loading}>
        {!empty && <EnvironmentCatalog items={items} counts={counts} selected={selected} profiles={profiles} filters={filters}
          onFilter={next => { setFilters(next); setShowDetail(false); setFailure('') }} disabled={busy || !!panel}
          onSelect={(item, open) => { setKey(entryKey(item)); setShowDetail(open); setFailure('') }} />}
        <div className={styles.detail}>
          {!panel && selected && <Button type="text" size="small" className={styles.back} icon={<ChevronLeft size={14} />}
            disabled={busy} onClick={() => setShowDetail(false)}>{t('app.back')}</Button>}
          {stale ? <div role="alert" className={styles.warning}>{t('commandEnvironmentManager.draftConflict')}</div>
            : failure && <div role="alert" className={styles.error}>{failure}</div>}
          {detail()}
        </div>
      </div>}
    {discard && <ConfirmDialog open danger title={t('hosts.unsavedTitle')} description={t('commandEnvironmentManager.discard')}
      confirmLabel={t('hosts.discardAndContinue')} onCancel={() => setDiscard(undefined)} onConfirm={() => cancel(discard === 'close')} />}
    {takeover && <ConfirmDialog open title={t('commandEnvironmentManager.takeOverTitle', { name: takeover.item.name })}
      description={<>
        <p>{t('commandEnvironmentManager.takeOverImpact', { count: takeover.snapshot?.items.length ?? 1 })}</p>
        <ul className={styles.impact}>
          {(takeover.snapshot?.items ?? entryBindings(takeover.item)).map(link =>
            <li key={link.id}>{profiles.get(link.ssh_profile_id)?.label ?? link.ssh_profile_id}</li>)}
        </ul>
      </>}
      onCancel={() => setTakeover(undefined)} confirmLabel={t('commandEnvironmentManager.takeOver')} onConfirm={() => void run(async () => {
        setTakeover(undefined)
        await api.takeOverEnvironment(takeover.item.id, takeover.item.revision, takeover.snapshot?.impact_token)
        saved(entryKey(takeover.item))
      })} />}
    {deleting && <ConfirmDialog open danger title={t('commandEnvironmentManager.deletePreset')}
      description={t('commandDispatch.environment.confirm', { name: deleting.name })}
      onCancel={() => setDeleting(undefined)} confirmLabel={t('app.delete')} onConfirm={() => void run(async () => {
        setDeleting(undefined)
        await api.deleteEnvironmentPreset(deleting.id, deleting.revision)
        saved()
      })} />}
    {impact && <TemplateImpactDialog name={impact.template.name} snapshot={impact.snapshot} profiles={profiles}
      platforms={impact.platforms} onCancel={() => setImpact(undefined)}
      onConfirm={() => void run(async () => {
        setImpact(undefined)
        const { template, update, snapshot } = impact
        if (update) await api.saveEnvironmentTemplate(template.id, {
          ...update, expected_revision: snapshot.revision, impact_token: snapshot.impact_token,
        })
        else await api.deleteEnvironmentTemplate(template.id, snapshot.revision, snapshot.impact_token)
        saved(update ? entryKey(template) : undefined)
      })} />}
  </Modal>
}
