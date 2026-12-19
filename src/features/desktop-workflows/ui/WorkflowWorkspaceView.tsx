import { Alert, App, Button, ConfigProvider, Segmented } from 'antd'
import { AppWindow, Workflow } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Definition, Step, StepKind, Version } from '#entities/desktop-workflow'
import { hostDesktopTargetKey, workflowCatalogWidthLimits, type ElementSelector, type WindowRule } from '#common/contracts'
import { useElementWidth, useResizablePanelWidth } from '#shared/hooks'
import { SidebarResizeHandle } from '#shared/ui'
import type { WorkflowMediaGateway, WorkflowSurfaceModel } from '../model/workspace/types'
import { copyStep, editStep, findStep, insertStep, maxWorkflowStepDepth, moveStep, newStep, stepTreeDepth } from '../model/steps'
import { isRunActive } from '../model/messages'
import { ParameterDialog } from './editor/ParameterDialog'
import { RunDialogView } from './execution/RunDialog'
import { RunReportView } from './execution/RunReport'
import { ScreenshotEditor } from './editor/ScreenshotEditor'
import { StepProperties } from './editor/StepProperties'
import { StepTree } from './editor/StepTree'
import { WorkflowCatalog } from './catalog/WorkflowCatalog'
import { editorCompactWidth } from '../model/editorLayout'
import { WorkflowEditorLayout, type WorkflowCanvasControls } from './editor/WorkflowEditorLayout'
import { WorkflowEditorToolbar } from './editor/WorkflowEditorToolbar'
import { WorkflowOverview } from './catalog/WorkflowOverview'
import { WorkflowHistoryDialog } from './history/WorkflowHistoryDialog'
import styles from './WorkflowWorkspace.module.scss'
import overlays from './shared/WorkflowOverlays.module.scss'
import { useWorkflowFeedback } from './shared/useWorkflowFeedback'
import { WorkflowAnalysis, type AnalysisTransfer } from './analysis/WorkflowAnalysis'
import { elementRunRequirements, elementStepRequiresText, isElementStep, workflowDefinitionForEdit } from '../model/elements/steps'
import { useScopedWindow } from '../model/elements/useScopedWindow'
import { hasWindowStepConflict, isWindowAction, legacyWindowScope, moveToWindow, rememberedWindows, stepAllowedInWindow, windowScopeForStep, windowSelectionFor } from '../model/windows'
import { WindowGroupActions } from './editor/windows/WindowGroupActions'
import { ScopedElementPreview } from './editor/windows/ScopedElementPreview'
import windowStyles from './editor/windows/ScopedElementPreview.module.scss'
import type { ImageSlot } from '../model/images'
import type { RemoteWorkflow } from '../api/remoteWorkflow'
import { useOCRDefaults } from './editor/useOCRDefaults'
import { newOCRQuery } from '../model/ocr'
import { WorkflowExchangeDialog } from './exchange/WorkflowExchangeDialog'
import { WorkflowExportDialog } from './exchange/WorkflowExportDialog'
import type { RunPagination } from '../model/useRemoteWorkflowData'

export function WorkflowWorkspaceView({ model, gateway, remote, pagination, headerActions, windowAction, onMediaTask, active = true, guided = false }: {
  model: WorkflowSurfaceModel; gateway: WorkflowMediaGateway; headerActions?: ReactNode; windowAction?: ReactNode; onMediaTask: (task: Promise<unknown>) => void
  active?: boolean; guided?: boolean; remote?: RemoteWorkflow; pagination?: RunPagination
}) {
  const { t } = useTranslation(); const { modal, message } = App.useApp()
  const viewGroupID = useId()
  const catalogID = useId()
  useWorkflowFeedback(model)
  const runOnly = remote?.gateway.remote?.manage === false
  const ocrDefaults = useOCRDefaults(gateway, !runOnly && remote?.access.analysis !== false)
  const confirmations = useRef(new Set<ReturnType<typeof modal.confirm>>())
  useEffect(() => {
    const instances = confirmations.current
    return () => { for (const instance of instances) instance.destroy(); instances.clear() }
  }, [])
  const confirm = (options: Parameters<typeof modal.confirm>[0]) => {
    const instance = modal.confirm({ ...options, afterClose: () => { confirmations.current.delete(instance); options.afterClose?.() } })
    confirmations.current.add(instance)
    return instance
  }
  const { state, actions, target } = model
  const current = useRef(model); current.current = model
  const { draft, dirty, view, selected, selectedRun, busy, loadingScriptID, presentation } = state
  const editorBusy = busy && loadingScriptID === undefined
  const { sessions } = model.environment
  const root = useRef<HTMLDivElement>(null)
  const historyTrigger = useRef<'menu' | 'settings'>('menu')
  const openedHistoryScript = useRef<string | undefined>(undefined)
  const body = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const mainWidth = useElementWidth(main)
  const [width, setWidth] = useState(1400)
  const [parametersOpen, setParametersOpen] = useState(false)
  const [exportVersion, setExportVersion] = useState<{ number: number; editingID: string; name: string; definition: Definition }>()
  const [analysisSlot, setAnalysisSlot] = useState<ImageSlot>('target')
  const [analysisTransfer, setAnalysisTransfer] = useState<AnalysisTransfer>()
  const [windowRefresh, setWindowRefresh] = useState<{ editingID: string; scope: string; count: number }>()
  useEffect(() => {
    const previous = openedHistoryScript.current
    openedHistoryScript.current = active ? state.history?.scriptID : undefined
    if (active && !state.history && previous && draft?.script?.id === previous && view === 'scripts') {
      root.current?.querySelector<HTMLElement>(`[data-history-trigger="${historyTrigger.current}"]`)?.focus()
    }
  }, [active, draft?.script?.id, state.history, view])
  const catalogCollapsed = presentation.catalogCollapsed ?? width < 1100
  const setCatalogPreference = (catalogCollapsed: boolean) => actions.presentation({ catalogCollapsed })
  const compact = width < 700
  const catalogOverlay = compact && !catalogCollapsed
  const { min: minCatalogWidth, max: maxCatalogWidth, default: defaultCatalogWidth } = workflowCatalogWidthLimits
  const catalogSpace = width - (compact ? 48 : 480)
  const catalogLimit = Math.min(maxCatalogWidth, Math.max(minCatalogWidth, Math.floor(catalogSpace)))
  const resizeCatalog = active && !guided && !catalogCollapsed && catalogLimit > minCatalogWidth
  const catalogResize = useResizablePanelWidth({
    defaultWidth: defaultCatalogWidth, minWidth: minCatalogWidth, maxWidth: catalogLimit,
    enabled: resizeCatalog, side: 'left', targetRef: body, cssVariableName: '--workspace-sidebar-width',
    preferredWidth: presentation.catalogWidth,
    onWidthChange: value => actions.presentation({ catalogWidth: Math.round(value ?? defaultCatalogWidth) }),
  })
  const editorWidth = (mainWidth || width - (catalogCollapsed || catalogOverlay ? 48 : catalogResize.width)) - 24
  const narrow = editorWidth < editorCompactWidth
  const step = findStep(draft?.definition.steps ?? [], selected)
  const mixed = (draft?.definition.schema_version ?? 0) >= 6
  const scoped = mixed || draft?.definition.schema_version === 5
  const legacy = !!draft && !scoped && elementRunRequirements(draft.definition.steps).window
  const canAddWindowGroup = !!draft && (draft.definition.schema_version !== 1 || !hasWindowStepConflict(draft.definition.steps)) &&
    (!legacy || stepTreeDepth(draft.definition.steps) < maxWorkflowStepDepth)
  const windowGroup = scoped ? windowScopeForStep(draft?.definition.steps ?? [], selected) : undefined
  const scopeID = windowGroup?.id ?? (legacy ? legacyWindowScope : undefined)
  const windowSelections = rememberedWindows(state)
  const { target: previewWindow, resolution } = useScopedWindow(gateway.elements, draft?.editingID, scopeID, windowGroup?.window_rule,
    scopeID ? windowSelectionFor(windowSelections, scopeID) : undefined, !runOnly && active && !guided && view === 'scripts')
  const previewKey = previewWindow ? hostDesktopTargetKey(previewWindow) : undefined
  const previewContext = useRef({ scopeID, previewKey })
  previewContext.current = { scopeID, previewKey }
  const elementStep = !!step && isElementStep(step.kind)
  useEffect(() => {
    if (!root.current) return
    const observer = new ResizeObserver(([entry]) => { if (entry?.contentRect.width > 0) setWidth(entry.contentRect.width) })
    observer.observe(root.current); return () => observer.disconnect()
  }, [])
  const guard = (next: () => void) => {
    if (!dirty) { next(); return }
    confirm({ title: t('desktopWorkflow.unsavedTitle'), content: t('desktopWorkflow.unsavedDescription'), okText: t('desktopWorkflow.discard'), onOk: next })
  }
  const change: typeof actions.change = patch => actions.change({ ...patch, ...(patch.definition ? { definition: workflowDefinitionForEdit(patch.definition) } : {}) })
  const changeStep = (value: Step) => {
    if (draft) change({ definition: { ...draft.definition, steps: editStep(draft.definition.steps, value.id, () => value) } })
  }
  const allowsStep = (kind: StepKind, parent?: string) => {
    if (!draft) return false
    const inside = !!windowScopeForStep(draft.definition.steps, parent)
    if (kind === 'window.scope') return !!gateway.elements && !guided && canAddWindowGroup && !inside && (!legacy || !parent)
    return scoped ? stepAllowedInWindow(kind, inside, mixed) : !isWindowAction(kind) && (!isElementStep(kind) || legacy)
  }
  const toggleStep = (id: string, disabled: boolean) => {
    if (!draft) return
    const steps = editStep(draft.definition.steps, id, value => ({ ...value, disabled }))
    if (scoped && !disabled && hasWindowStepConflict(steps, false, mixed)) {
      void message.warning(t('desktopWorkflow.windows.enableConflict'))
      return
    }
    change({ definition: { ...draft.definition, steps } })
  }
  const addStep = (kind: StepKind, parent?: string, branch?: 'steps' | 'else') => {
    if (!draft || !allowsStep(kind, parent)) return
    if (kind.startsWith('ocr.') && !ocrDefaults.value) { void message.warning(t('desktopWorkflow.ocr.settingsFailed')); return }
    const value = newStep(kind)
    if (kind.startsWith('ocr.') && ocrDefaults.value) value.ocr = newOCRQuery(ocrDefaults.value)
    let steps = draft.definition.steps
    let previousGroup: Step | undefined
    if (legacy && kind === 'window.scope') {
      previousGroup = { ...newStep('window.scope'), steps }
      steps = [previousGroup]
    }
    steps = insertStep(steps, value, parent, branch)
    change({ definition: { ...draft.definition, schema_version: kind === 'window.scope' && !scoped && !legacy ? 6 : draft.definition.schema_version, steps } })
    if (previousGroup && windowSelections?.[legacyWindowScope]) {
      actions.windowSelection({ editingID: draft.editingID, scopeID: previousGroup.id, target: windowSelections[legacyWindowScope] })
    }
    actions.selectStep(value.id)
    if (isElementStep(kind)) {
      const groupID = windowScopeForStep(steps, value.id)?.id ?? legacyWindowScope
      setWindowRefresh(old => ({ editingID: draft.editingID, scope: groupID, count: (old?.count ?? 0) + 1 }))
    }
  }
  const windowHeader = (id: string, onSelected: () => void, rule?: WindowRule, name?: string) => draft && gateway.elements && !guided &&
    <WindowGroupActions key={`${draft.editingID}:${id}`} gateway={gateway.elements} scopeID={id} rule={rule} name={name}
      target={id === scopeID ? previewWindow : windowSelectionFor(windowSelections, id)} legacy={!scoped && id === legacyWindowScope}
      onWindowChosen={onSelected}
      onTarget={(target, rule) => {
        actions.windowSelection({ editingID: draft.editingID, scopeID: id, target, rule })
        if (scoped && id !== scopeID) actions.selectStep(id)
      }}
      onRule={window_rule => {
        const latest = current.current.state.draft
        if (latest?.editingID === draft.editingID) current.current.actions.change({ definition: {
          ...latest.definition, steps: editStep(latest.definition.steps, id, group => ({ ...group, window_rule })),
        } })
      }} />
  const applyControl = (selector: ElementSelector, enable?: boolean) => {
    const model = current.current
    const latest = model.state.draft
    const selectedStep = findStep(latest?.definition.steps ?? [], model.state.selected)
    if (!latest || model.state.view !== 'scripts' || latest.editingID !== draft?.editingID || !selectedStep || selectedStep.id !== step?.id ||
      !selectedStep.element || selectedStep.kind !== step.kind ||
      selectedStep.element.action?.kind !== step.element?.action?.kind ||
      JSON.stringify(selectedStep.element.selector) !== JSON.stringify(step.element?.selector) ||
      elementStepRequiresText(selectedStep) && selector.role !== 'textfield' ||
      previewContext.current.scopeID !== scopeID || previewContext.current.previewKey !== previewKey) {
      throw Object.assign(new Error('workflow_editor_changed'), { code: 'workflow_editor_changed' })
    }
    model.actions.change({ definition: {
      ...latest.definition, steps: editStep(latest.definition.steps, selectedStep.id, value => ({
        ...value, ...(enable ? { disabled: false } : {}), element: { ...selectedStep.element, selector },
      })),
    } })
  }
  const create = () => guard(() => actions.create(t('desktopWorkflow.newScript')))
  const load = actions.load
  const save = actions.save
  const validate = actions.validate
  const history = actions.history
  const openRun = actions.openRun
  const openImport = state.exchange?.available ? () => { void actions.exchange?.({ kind: 'import' }) } : undefined
  const openExport = (version?: Version) => {
    if (!draft?.script) return
    if (version && version.script_id !== draft.script.id) return
    if (!version && dirty) { void message.warning(t('desktopWorkflow.exchange.saveFirst')); return }
    const definition = version?.definition ?? draft.definition
    // 弹窗展示与最终导出绑定同一已保存版本，避免等待用户选择时草稿刷新改变目标。
    setExportVersion({ number: version?.number ?? draft.script.revision, editingID: draft.editingID, name: version?.name ?? draft.script.name, definition })
  }
  const remove = () => confirm({ title: t('desktopWorkflow.deleteScript'), content: t('desktopWorkflow.deleteHint'), okButtonProps: { danger: true }, onOk: actions.remove })
  const showRun = actions.showRun
  const properties = step && <StepProperties step={step} ocrDefaults={ocrDefaults.value} parameters={draft?.definition.parameters ?? []} onChange={changeStep} />
  const latest = model.scripts.find((item) => item.id === draft?.script?.id)
  const externallyUpdated = !!draft?.script && !!latest && latest.revision > draft.script.revision
  const selectScript = (id: string) => {
    if (id === draft?.script?.id && !dirty && !externallyUpdated && !loadingScriptID) {
      if (compact) setCatalogPreference(true)
      return
    }
    guard(() => {
      void load(id).then(opened => {
        if (opened && compact) setCatalogPreference(true)
      }, () => {
        // 独立窗口的命令适配器负责显示传输错误。
      })
    })
  }
  const activeCount = model.runs.filter((run) => isRunActive(run.state)).length
  const canvasKey = `${draft?.editingID}:${scopeID ?? ''}:${previewKey ?? ''}`
  const shortcutScope = active && !guided && !busy && !catalogOverlay ? root : undefined
  const stepExecution = draft && shortcutScope ? { schemaVersion: draft.definition.schema_version, parameters: draft.definition.parameters } : undefined
  const renderScreenshot = (canvas: WorkflowCanvasControls, screenActions?: ReactNode) => <ScreenshotEditor remote={!!remote} key={canvasKey} slot={analysisSlot} onSlotChange={setAnalysisSlot}
    analysisTransfer={!scopeID && analysisTransfer?.editingID === draft?.editingID ? analysisTransfer : undefined}
    onTransferApplied={() => setAnalysisTransfer(undefined)} enabled={!guided && (!scopeID || active)} fixedWindow={!!scopeID} sceneWindow={mixed && !!scopeID} gateway={gateway}
    hostSources={scopeID ? [] : model.environment.hostSources} sessions={scopeID ? [] : sessions}
    target={scopeID ? { mode: 'host', host: previewWindow, id: previewKey } : target} onTargetChange={actions.target}
    step={step} onMediaTask={onMediaTask} headerActions={screenActions} headerStart={canvas.start} headerEnd={canvas.end}
    stepExecution={canvas.visible ? stepExecution : undefined}
    shortcutScope={canvas.visible ? shortcutScope : undefined}
    onChange={(id, edit) => {
      const latest = current.current.state.draft
      if (latest && latest.editingID === draft?.editingID) current.current.actions.change({ definition: workflowDefinitionForEdit({ ...latest.definition, steps: editStep(latest.definition.steps, id, edit) }) })
    }} />
  const renderCanvas = (openProperties: () => void, canvas: WorkflowCanvasControls) => {
    if (scopeID && draft && active && !guided && previewWindow && gateway.elements) return <ScopedElementPreview
      key={canvasKey} target={previewWindow} gateway={gateway.elements} step={step}
      refresh={windowRefresh?.editingID === draft.editingID && windowRefresh.scope === scopeID ? windowRefresh.count : undefined}
      headerStart={canvas.start} headerEnd={canvas.end}
      stepExecution={canvas.visible ? stepExecution : undefined} executePreviewStep={gateway.executePreviewStep}
      shortcutScope={canvas.visible ? shortcutScope : undefined}
      renderScreenshot={elementStep ? undefined : actions => renderScreenshot(canvas, actions)}
      onApply={elementStep ? (selector, enable) => {
        applyControl(selector, enable)
        openProperties()
      } : undefined} />
    if (!scopeID || previewWindow && !elementStep) return renderScreenshot(canvas)
    return <section className={windowStyles.empty}>
      {(canvas.start || canvas.end) && <div className={windowStyles['empty-actions']}><span>{canvas.start}</span><span>{canvas.end}</span></div>}
      <AppWindow size={29} strokeWidth={1.5} aria-hidden />
      <span>{resolution ? t(`desktopWorkflow.windows.status.${resolution.state}`, { count: resolution.candidates?.length ?? 0 })
        : t(windowGroup?.window_rule && !previewWindow ? 'desktopWorkflow.windows.resolving' : 'desktopWorkflow.windows.pickFirst')}</span>
    </section>
  }
  return <ConfigProvider
    select={{ classNames: { popup: { root: overlays.select } } }}
    drawer={{ classNames: { section: overlays.drawer, header: overlays['overlay-header'], body: overlays['drawer-body'] } }}
    modal={{ classNames: { container: overlays.dialog, header: overlays['dialog-header'] } }}
  ><div ref={root} className={styles.workspace} data-narrow={narrow || undefined} data-tour="automation-view" data-active-view={view} data-tour-busy={busy || undefined}>
    <header className={styles['workspace-header']}>
      <div className={styles['header-navigation']}>
        <div className={styles['workspace-title']}><Workflow size={18} aria-hidden="true" /><strong>{t('desktopWorkflow.workflow')}</strong></div>
        <Segmented<'scripts' | 'runs'> className={styles['view-tabs']} classNames={{ item: styles['view-tab'], label: styles['view-tab-label'] }}
          data-tour="automation-history" aria-label={t('desktopWorkflow.workflow')} name={`workflow-view-${viewGroupID}`} tabIndex={-1} value={view} onChange={actions.view}
          options={[
            { value: 'scripts', label: <span className={styles['view-tab-text']}>{t('desktopWorkflow.analysisWorkspace.workbench')}</span> },
            { value: 'runs', label: <span className={styles['view-tab-text']}>{t('desktopWorkflow.executionHistory')}</span> },
          ]} />
      </div>
      <div className={styles['workspace-actions']} data-tour="automation-actions">
        {!runOnly && <WorkflowAnalysis remote={!!remote} elementsOnly={remote?.access.analysis === false} model={model} gateway={gateway} active={active} guided={guided} slot={step?.kind.startsWith('image.') || step?.kind.startsWith('ocr.') || step?.kind === 'if' ? 'image' : step?.kind === 'pointer.drag' ? analysisSlot : 'target'} onMediaTask={onMediaTask} onApplied={setAnalysisTransfer} scopedWindow={!!scopeID} />}
        {activeCount > 0 && <button type="button" className={styles['active-runs']} onClick={() => { const first = model.runs.find((run) => isRunActive(run.state)); if (first) showRun(first.id) }}>{t('desktopWorkflow.activeRuns', { count: activeCount })}</button>}
        {windowAction}{headerActions && <div className={styles['header-extension']}>{headerActions}</div>}
      </div>
    </header>
    <div ref={body} className={styles.body} data-collapsed={catalogCollapsed || undefined} data-overlay={catalogOverlay || undefined}>
      <WorkflowCatalog id={catalogID} scripts={model.scripts} runs={model.runs} view={view} selectedScript={draft?.script?.id} selectedRun={selectedRun} loadingScriptID={loadingScriptID}
        active={active && !guided && !catalogResize.resizing} busy={busy} loading={model.loading} collapsed={catalogCollapsed}
        onToggle={() => setCatalogPreference(!catalogCollapsed)} onCreate={runOnly ? undefined : () => { create(); if (compact) setCatalogPreference(true) }}
        onSelectScript={selectScript} pagination={pagination}
        onSelectRun={(id) => { showRun(id); if (compact) setCatalogPreference(true) }} queries={presentation.queries} runFilter={presentation.runFilter}
        onQueriesChange={queries => actions.presentation({ queries })} onRunFilterChange={runFilter => actions.presentation({ runFilter })} onRefresh={actions.refresh} />
      {resizeCatalog && <SidebarResizeHandle controls={catalogID} resize={catalogResize} className={styles['catalog-resize']} />}
      {catalogOverlay && <button type="button" className={styles['catalog-mask']} aria-label={t('desktopWorkflow.collapseLibrary')} onClick={() => setCatalogPreference(true)} />}
      <main ref={main} className={styles.main} inert={catalogOverlay || view === 'scripts' && !!loadingScriptID}>
        {view === 'scripts' ? runOnly ? <div className={windowStyles.empty}>
          <Workflow size={32} strokeWidth={1.5} aria-hidden />
          <strong>{draft?.name || t('desktopWorkflow.remote.pick')}</strong>
          {draft?.description && <span>{draft.description}</span>}
          {draft?.script && <Button type="primary" disabled={busy || externallyUpdated} onClick={() => openRun(false)}>{t('desktopWorkflow.startRun')} · v{draft.script.revision}</Button>}
          {externallyUpdated && <Button onClick={() => void load(draft!.script!.id)}>{t('desktopWorkflow.loadLatest')}</Button>}
        </div> : draft ? <>
          {ocrDefaults.error != null && <Alert type="warning" title={t('desktopWorkflow.ocr.settingsFailed')} action={<Button onClick={ocrDefaults.refresh}>{t('app.retry')}</Button>} />}
          {externallyUpdated && <Alert type="info" title={t('desktopWorkflow.externalUpdate')} description={t('desktopWorkflow.externalUpdateHint')} action={<Button size="small" disabled={busy} onClick={() => guard(() => void load(draft!.script!.id))}>{t('desktopWorkflow.loadLatest')}</Button>} />}
          {!mixed && scoped && <Alert type="info" title={t('desktopWorkflow.windows.upgradeHint')} action={<Button size="small" disabled={busy}
            onClick={() => change({ definition: { ...draft.definition, schema_version: 6 } })}>{t('desktopWorkflow.windows.upgrade')}</Button>} />}
          <WorkflowEditorToolbar key={draft.editingID} name={draft.name} description={draft.description} tags={draft.tags} revision={draft.script?.revision} parameterCount={draft.definition.parameters.length} dirty={dirty} busy={editorBusy} onChange={change} onSave={() => void save()} onValidate={() => void validate()} onRun={openRun} onParameters={() => setParametersOpen(true)} onHistory={source => { historyTrigger.current = source; void history() }} onImport={openImport} onExport={state.exchange?.available ? () => openExport() : undefined} exchangeBusy={state.exchange?.busy} onCopy={() => guard(() => actions.copy(t('desktopWorkflow.copyName', { name: draft.name })))} onRemove={remove} />
          <WorkflowEditorLayout width={editorWidth} busy={busy} presentation={presentation} onPresentation={actions.presentation} properties={properties}
            chain={(collapseControl, onSelected) => <StepTree steps={draft.definition.steps} selected={selected} headerAction={collapseControl} onSelect={id => { actions.selectStep(id); onSelected() }}
              foldedSteps={presentation.foldedSteps ?? []} onFoldChange={foldedSteps => actions.presentation({ foldedSteps })}
              allows={allowsStep} mixedWindows={mixed}
              windowHeader={group => windowHeader(group.id, onSelected, group.window_rule, group.name)} legacyHeader={legacy && windowHeader(legacyWindowScope, onSelected)}
              onMoveToWindow={scoped ? (id, group) => {
                const next = moveToWindow(draft.definition.steps, id, group, mixed)
                if (next !== draft.definition.steps) {
                  change({ definition: { ...draft.definition, steps: next } })
                  actions.selectStep(id)
                  void message.info(t('desktopWorkflow.windows.verifyMoved'))
                }
              } : undefined}
              onAdd={(kind, parent, branch) => {
                addStep(kind, parent, branch)
                if (isElementStep(kind)) onSelected()
              }}
              onMove={(id, delta) => change({ definition: { ...draft.definition, steps: moveStep(draft.definition.steps, id, delta) } })}
              onCopy={(id) => change({ definition: { ...draft.definition, steps: copyStep(draft.definition.steps, id) } })}
              onRemove={(id) => change({ definition: { ...draft.definition, steps: editStep(draft.definition.steps, id, () => undefined) } })}
              onToggle={toggleStep} />} >
            {renderCanvas}
          </WorkflowEditorLayout>
          {parametersOpen && <ParameterDialog value={draft.definition.parameters} onSave={(parameters) => change({ definition: { ...draft.definition, parameters } })} onClose={() => setParametersOpen(false)} />}
        </> : <div className={styles['overview-scroll']}><WorkflowOverview scriptCount={model.scripts.length} runs={model.runs} busy={editorBusy || state.exchange?.busy} onCreate={create} onImport={openImport} onRun={showRun} /></div> : null}
        {view === 'scripts' && model.execution.launch && <RunDialogView remote={remote} launch={model.execution.launch} environment={model.environment} elementGateway={gateway.elements}
            preferredWindows={windowSelections} onTargetChange={actions.target} onChange={actions.changeRun} onSubmit={actions.start} onClose={actions.closeRun} />}

        {/* 保留未确认控制请求的标识；隐藏报告只暂停读取，不取消远端执行。 */}
        <RunReportView remote={remote} gateway={gateway} id={selectedRun} report={model.execution.report} active={view === 'runs'} onControl={actions.control} onRefresh={actions.refreshReport} onView={actions.viewDesktop}
          expansion={state.presentation.reportExpansion} onExpansionChange={reportExpansion => actions.presentation({ reportExpansion })} />
      </main>
    </div>
    <WorkflowExchangeDialog model={model} gateway={gateway} guard={guard} />
    {active && state.history && <WorkflowHistoryDialog key={state.history.id} state={state.history} dirty={dirty} busy={busy}
      onCommand={actions.historyCommand} onExport={state.exchange?.available ? openExport : undefined} exportBusy={state.exchange?.busy} />}
    {exportVersion && exportVersion.editingID === draft?.editingID && <WorkflowExportDialog remote={!!remote} name={exportVersion.name} revision={exportVersion.number} definition={exportVersion.definition}
      onClose={() => setExportVersion(undefined)} onExport={layout => { void actions.exchange?.({ kind: 'export', version: exportVersion.number, layout }); setExportVersion(undefined) }} />}
  </div></ConfigProvider>
}
