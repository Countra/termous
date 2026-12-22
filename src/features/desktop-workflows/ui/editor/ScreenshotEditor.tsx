import { hostDesktopTargetKey, type HostDesktopSource } from '#common/contracts'
import { TermousApiError } from '#shared/api'
import { Alert, Button, ConfigProvider, Select, Spin, Tooltip } from 'antd'
import { Hand, ImagePlus, Monitor, RefreshCw, Scaling, ScanSearch } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Located, OCRObservation, OCRSpan, Point, Preview, Region, Snapshot, Step } from '#entities/desktop-workflow'
import type { EditorPreview, SourceLoadStatus, TrialHold, WorkflowMediaGateway, WorkflowSession } from '../../model/workspace/types'
import { blankImage, previewRegion, setStepImage, stepImage, type ImageSlot } from '../../model/images'
import { workflowFailure } from '../../model/failure'
import { workflowError } from '../../model/messages'
import { isTargetAvailable, type WorkflowTarget } from '../../model/target'
import { WorkflowSourceSelect } from '../shared/WorkflowSourceSelect'
import styles from './ScreenshotEditor.module.scss'
import { PreviewModeControl, type PreviewMode } from './PreviewModeControl'
import { ScreenshotCanvas } from './ScreenshotCanvas'
import { ScreenshotTemplatePreview } from './ScreenshotTemplatePreview'
import type { AnalysisTransfer } from '../analysis/WorkflowAnalysis'
import { stepOCR, setStepOCR } from '../../model/ocr'
import { useOCRPreview } from './useOCRPreview'
import { OCRPreviewPanel } from './OCRPreviewPanel'
import { OCROverlay } from './OCROverlay'
import { OCRScopeControl } from './OCRScopeControl'
import { useWorkflowPreviewShortcut } from './useWorkflowPreviewShortcut'
import { PreviewStepButton, type PreviewStepSettings } from './PreviewStepButton'
import { usePreviewStepExecution } from './usePreviewStepExecution'

interface Props {
  remote?: boolean; hostSources?: HostDesktopSource[]; slot?: ImageSlot; onSlotChange?: (slot: ImageSlot) => void
  hostSourceStatus?: SourceLoadStatus; sessionStatus?: SourceLoadStatus
  analysisTransfer?: AnalysisTransfer; onTransferApplied?: () => void
  enabled?: boolean; fixedWindow?: boolean; sceneWindow?: boolean
  target: WorkflowTarget; onTargetChange: (target: WorkflowTarget) => void
  gateway: WorkflowMediaGateway; sessions: WorkflowSession[]; step?: Step
  editingID?: string; stepExecution?: PreviewStepSettings
  onChange: (id: string, edit: (step: Step) => Step) => void
  onMediaTask?: (task: Promise<unknown>) => void
  headerActions?: ReactNode; headerStart?: ReactNode; headerEnd?: ReactNode
  shortcutScope?: RefObject<HTMLDivElement | null>
}

const windowMinimizedCode = 'desktop_capture_window_minimized'

export function ScreenshotEditor({ remote, hostSources = [], slot: externalSlot, onSlotChange, analysisTransfer, onTransferApplied, target: desktopTarget,
  onTargetChange, gateway, sessions, hostSourceStatus, sessionStatus, step, onChange, onMediaTask, enabled = true, fixedWindow, sceneWindow,
  headerActions, headerStart, headerEnd, shortcutScope, editingID, stepExecution }: Props) {
  const { t, i18n } = useTranslation()
  const session = desktopTarget.mode === 'session' ? desktopTarget.id : undefined
  const [attachment, setPreview] = useState<Preview>()
  const preview = attachment?.id
  const [hold, setHold] = useState<TrialHold>()
  const language = i18n?.language
  const holdDuration = useMemo(() => {
    if (!hold) return
    const seconds = Math.ceil(hold.ms / 1000)
    const minutes = seconds % 60 === 0
    return new Intl.NumberFormat(language, {
      style: 'unit', unit: minutes ? 'minute' : 'second', unitDisplay: 'long',
    }).format(minutes ? seconds / 60 : seconds)
  }, [hold, language])
  const executeStep = usePreviewStepExecution(gateway.executePreviewStep, stepExecution && step, session ? setHold : undefined)
  useEffect(() => {
    if (!hold) return
    const timer = setTimeout(() => setHold(undefined), Math.max(0, hold.until - Date.now()))
    return () => clearTimeout(timer)
  }, [hold])
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [url, setURL] = useState<string>()
  const [mode, setMode] = useState<{ context: string; value: PreviewMode }>()
  const [editingOCR, setEditingOCR] = useState<string>()
  const [localSlot, setLocalSlot] = useState<ImageSlot>('target')
  const slot = externalSlot ?? localSlot
  const setSlot = (value: ImageSlot) => { setLocalSlot(value); onSlotChange?.(value) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [minimized, setMinimized] = useState(false)
  const [matched, setMatched] = useState<Located>()
  const [ocrSelection, setOCRSelection] = useState<{ observation: OCRObservation; id: number }>()
  const [sceneView, setSceneView] = useState<{ context: string; active: boolean }>()
  const [scenePoint, setScenePoint] = useState<{ context: string; point: Point }>()
  const [previewRevision, setPreviewRevision] = useState(0)
  const reportError = useCallback((error: unknown) => {
    const { code } = workflowFailure(error)
    if (code === 'desktop_workflow_not_found') setHold(undefined)
    if (code === windowMinimizedCode) {
      setMinimized(true)
      setSnapshot(undefined)
      setMatched(undefined)
    }
    setError(error)
  }, [])
  const acceptSnapshot = useCallback((shot: Snapshot) => {
    setSnapshot(shot)
    setMinimized(false)
    setError(undefined)
  }, [])
  const request = useRef<AbortController | undefined>(undefined)
  const working = useRef(false)
  const epoch = useRef(0)
  const selectionVersion = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const host = desktopTarget.mode === 'host' && (fixedWindow ? desktopTarget.host?.host.kind === 'window' : isTargetAvailable(desktopTarget, sessions, [], hostSources)) ? desktopTarget.host : undefined
  const hostKey = host && hostDesktopTargetKey(host)
  const currentHost = useRef(host)
  currentHost.current = host
  const generation = isTargetAvailable(desktopTarget, sessions) ? desktopTarget.connectionGeneration : undefined
  const canRefresh = enabled && !busy && !!(host || session && generation)
  const errorCode = error != null ? workflowFailure(error).code : undefined
  const activeSlot: ImageSlot = step?.kind.startsWith('image.') || step?.kind.startsWith('ocr.') || step?.kind === 'if' ? 'image' : step?.kind === 'pointer.drag' ? slot : 'target'
  const target = step && stepImage(step, activeSlot)
  const ocrQuery = step && stepOCR(step,activeSlot)
  const ocrBound = !!step?.bindings?.[activeSlot === 'image' ? 'ocr_text' : activeSlot === 'target' ? 'target_ocr_text' : 'end_target_ocr_text']
  const pointTarget = step?.[activeSlot === 'end_target' ? 'end_target' : 'target']
  const selectable = !!step && (step.kind.startsWith('pointer.') || step.kind.startsWith('image.') || step.kind.startsWith('ocr.') || step.kind === 'if')
  const showEditingTools = !fixedWindow || selectable
  // 手动切换仅针对当前步骤和目标，优先还原模板来源，再还原查找区域。
  const modeContext = JSON.stringify([step?.id, step?.kind, activeSlot, pointTarget?.kind])
  const defaultMode: PreviewMode = ocrQuery ? 'region' : target?.template_source ? 'template' : target?.region ? 'region' : step?.kind.startsWith('pointer.') && pointTarget?.kind !== 'image' ? 'point' : 'template'
  if (mode && mode.context !== modeContext) setMode(undefined)
  const selectionMode = ocrQuery ? 'region' : mode?.context === modeContext ? mode.value : defaultMode
  const source = selectionMode === 'template' ? target?.template_source : selectionMode === 'region' ? ocrQuery ?? target : undefined
  const viewContext = JSON.stringify([hostKey, modeContext, selectionMode])
  const scenePreview = sceneWindow === true && (sceneView?.context === viewContext ? sceneView.active
    : selectionMode === 'point' ? pointTarget?.kind !== 'point' || !!pointTarget.window_anchor
    : !!source?.window_projection)
  const displayScene = snapshot ? !!snapshot.metadata.window_scene : scenePreview
  const screenshot = displayScene ? snapshot?.metadata.screenshot_id : undefined
  const pointAnchor = pointTarget?.window_anchor
  const pointX = pointTarget?.x ?? 0
  const pointY = pointTarget?.y ?? 0
  const pointContext = JSON.stringify([viewContext, preview, screenshot, pointAnchor, pointX, pointY])
  const scopeContext = JSON.stringify([modeContext, preview, ocrQuery?.region, ocrQuery?.reference_width, ocrQuery?.reference_height])
  if (editingOCR && (editingOCR !== scopeContext || !ocrQuery)) setEditingOCR(undefined)
  const ocrEditing = !!ocrQuery && editingOCR === scopeContext

  useEffect(() => { ++selectionVersion.current }, [step?.id, activeSlot, snapshot])
  useEffect(() => {
    if (!analysisTransfer || analysisTransfer.stepID !== step?.id || analysisTransfer.slot !== activeSlot) return
    request.current?.abort()
    acceptSnapshot(analysisTransfer.snapshot); setMatched(undefined); setBusy(false)
    onTransferApplied?.()
  }, [analysisTransfer, activeSlot, step?.id, onTransferApplied, acceptSnapshot])

  useEffect(() => {
    // 来源目录刷新可以更新标题，截图观察只随窗口身份或手动刷新重建。
    const host = currentHost.current
    let closed = false; let id: string | undefined
    const close = () => {
      if (!id) return
      const closing = id; id = undefined
      void gateway.closePreview(closing).catch(() => { console.warn('[termous:workflow] 截图观察清理失败，将由预览租约回收') })
    }
    const controller = new AbortController(); const version = ++epoch.current
    request.current?.abort(); request.current = controller
    working.current = false
    setPreview(undefined); setHold(undefined); setSnapshot(undefined); setMatched(undefined); setError(undefined); setMinimized(false)
    if (!enabled || (!host && (!session || !generation))) { setBusy(false); return () => { closed = true; epoch.current = version + 1; request.current?.abort(); controller.abort() } }
    setBusy(true)
    const open = async (): Promise<EditorPreview | undefined> => {
      if (host) return gateway.openPreview('', 0, host)
      if (!editingID || !gateway.openEditorPreview) return gateway.openPreview(session!, generation!)
      // 等本轮挂载稳定后再领取预览，避免严格模式的试挂载提前消费交接。
      await Promise.resolve()
      if (!closed) return gateway.openEditorPreview(session!, generation!, editingID)
    }
    void open().then(async (value) => {
      if (!value) return
      id = value.id
      if (closed) return
      setPreview(value)
      if (value.hold && value.hold.until > Date.now()) setHold(value.hold)
      const shot = await (scenePreview ? gateway.capture(id, controller.signal, true) : gateway.capture(id, controller.signal))
      if (!closed && !controller.signal.aborted) acceptSnapshot(shot)
    }).catch((reason) => { if (!closed && !controller.signal.aborted) reportError(reason) }).finally(() => {
      if (!closed) setBusy(false)
      else close()
    })
    return () => { closed = true; epoch.current = version + 1; request.current?.abort(); controller.abort(); close() }
  }, [enabled, gateway, editingID, session, generation, hostKey, previewRevision, scenePreview, reportError, acceptSnapshot])

  useEffect(() => {
    if (!snapshot) { setURL(undefined); return }
    const value = URL.createObjectURL(snapshot.blob); setURL(value)
    return () => URL.revokeObjectURL(value)
  }, [snapshot])

  useEffect(() => {
    if (selectionMode !== 'point' || !pointAnchor || !preview || !screenshot || !gateway.windowPoint) return
    const controller = new AbortController()
    void gateway.windowPoint(preview, screenshot, { x: pointX, y: pointY, window_anchor: pointAnchor }, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) setScenePoint({ context: pointContext, point: { x: value.x ?? 0, y: value.y ?? 0 } })
      }).catch(error => {
        const code = workflowFailure(error).code
        if (!controller.signal.aborted && (!code || !['desktop_display_stale', 'desktop_window_layout_stale', 'desktop_window_point_obscured'].includes(code))) reportError(error)
      })
    return () => controller.abort()
  }, [selectionMode, pointAnchor, pointX, pointY, pointContext, gateway, preview, screenshot, reportError])

  const perform = (work: (signal: AbortSignal) => Promise<void>, { waitForHandoff = true } = {}) => {
    if (busy || working.current) return Promise.resolve(false)
    working.current = true
    const version = epoch.current; const controller = new AbortController()
    request.current?.abort(); request.current = controller; setBusy(true); setError(undefined)
    const task = (async () => {
      try { await work(controller.signal); return !controller.signal.aborted && version === epoch.current }
      catch (reason) {
        if (!controller.signal.aborted && version === epoch.current) reportError(reason)
        return false
      }
      finally { if (version === epoch.current) { working.current = false; setBusy(false) } }
    })()
    // 交接等待可能写入草稿的媒体任务。单步执行随当前预览取消。
    if (waitForHandoff) onMediaTask?.(task)
    return task
  }
  const reopenPreview = () => {
    if (!canRefresh || working.current) return false
    setPreviewRevision(value => value + 1)
    return true
  }
  const capturePreview = async (id: string, signal: AbortSignal) => {
    const shot = await (scenePreview ? gateway.capture(id, signal, true) : gateway.capture(id, signal))
    if (!signal.aborted) {
      acceptSnapshot(shot)
      setMatched(undefined)
    }
  }
  const refreshScreenshot = (restore?: NonNullable<WorkflowMediaGateway['restorePreviewWindow']>) => {
    if (!canRefresh || working.current) return false
    if (!restore && (!preview || errorCode === 'desktop_workflow_not_found')) return reopenPreview()
    if (!preview) return false
    void perform(async signal => {
      if (restore) {
        await restore(preview, signal)
        signal.throwIfAborted()
        setMinimized(false)
      }
      await capturePreview(preview, signal)
    })
    return true
  }
  const refreshBindings = useWorkflowPreviewShortcut(shortcutScope, refreshScreenshot)
  const upload = (blob: Blob) => {
    if (!step || !selectable) return
    const savedStep = step; const savedSlot = activeSlot; const version = epoch.current
    void perform(async (signal) => {
      const asset = await gateway.upload(blob)
      if (!signal.aborted && version === epoch.current) onChange(savedStep.id, (existing) => setStepImage(existing, savedSlot, { ...(stepImage(existing, savedSlot) ?? blankImage()), asset_id: asset.id, anchor: undefined, template_source: undefined }))
    })
  }
  const selectPoint = (point: Point) => {
    if (!step || !snapshot || !selectable || busy) return
    const field = activeSlot === 'end_target' ? 'end_target' : 'target'
    const meta = snapshot.metadata
    if (meta.window_scene) {
      if (!preview || !meta.screenshot_id || !gateway.windowPoint) return
      const select = gateway.windowPoint.bind(gateway, preview, meta.screenshot_id)
      const version = selectionVersion.current
      void perform(async signal => {
        const target = await select(point, signal)
        if (!signal.aborted && version === selectionVersion.current) {
          onChange(step.id, existing => ({ ...existing, [field]: target }))
        }
      })
      return
    }
    onChange(step.id, (existing) => ({ ...existing, [field]: { kind: 'point', ...point, reference_width: meta.desktop_width, reference_height: meta.desktop_height } }))
  }
  const previewQuery = ocrQuery && snapshot && !ocrQuery.region
    ? { ...ocrQuery, window_projection: snapshot.metadata.window_projection }
    : ocrQuery
  const ocr = useOCRPreview(gateway,preview,`${step?.id}:${activeSlot}`,previewQuery,value => {acceptSnapshot(value);setMatched(undefined)})
  const currentOCR = !ocrEditing && ocr.value?.image === snapshot?.blob ? ocr.value : undefined
  // 列表和覆盖层使用同一组服务端匹配结果，保留原始编号与完整观察统计。
  const ocrSpans = currentOCR?.observation.spans.filter(span => span.matched) ?? []
  const selectedOCR = ocrSelection?.observation === currentOCR?.observation ? ocrSelection?.id : undefined
  useEffect(() => { if (!currentOCR) setOCRSelection(undefined) }, [currentOCR])
  const selectOCR = (span: OCRSpan) => {
    if (!currentOCR || busy || !step || !ocrQuery) return
    setOCRSelection({ observation: currentOCR.observation, id: span.id })
    if (ocrBound) return
    ocr.retainText(span.text)
    onChange(step.id, existing => {
      const query = stepOCR(existing, activeSlot)
      const binding = activeSlot === 'image' ? 'ocr_text' : activeSlot === 'target' ? 'target_ocr_text' : 'end_target_ocr_text'
      return query && !existing.bindings?.[binding] ? setStepOCR(existing, activeSlot, { ...query, window_projection: previewQuery?.window_projection, text: span.text }) : existing
    })
  }
  const applySelection = async (region: Region, image?: HTMLImageElement, kind: PreviewMode = selectionMode) => {
    if (!step || !selectable || !snapshot || busy) return false
    const meta = snapshot.metadata
    if (kind === 'region') {
      if (ocrQuery) {
        if (!ocrEditing) return false
        onChange(step.id,existing => setStepOCR(existing,activeSlot,{...ocrQuery,region,window_projection:meta.window_projection,reference_width:meta.desktop_width,reference_height:meta.desktop_height}))
        setEditingOCR(undefined)
        return true
      }
      onChange(step.id, (existing) => setStepImage(existing, activeSlot, { ...(stepImage(existing, activeSlot) ?? blankImage()), region, window_projection: meta.window_projection, reference_width: meta.desktop_width, reference_height: meta.desktop_height }))
      return true
    }
    const version = epoch.current; const selection = selectionVersion.current; const stepID = step.id; const selectedSlot = activeSlot
    return perform(async (signal) => {
      // 解码也属于媒体任务；切换步骤或画面后不能把旧区域应用到新上下文。
      let sourceImage = image
      if (!sourceImage) {
        if (!url) throw new Error(t('desktopWorkflow.cropFailed'))
        sourceImage = new Image(); sourceImage.src = url
        await sourceImage.decode()
      }
      if (signal.aborted || version !== epoch.current || selection !== selectionVersion.current) return
      const canvas = document.createElement('canvas'); canvas.width = region.width; canvas.height = region.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error(t('desktopWorkflow.cropFailed'))
      context.drawImage(sourceImage, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (signal.aborted || version !== epoch.current || selection !== selectionVersion.current) return
      if (!blob) throw new Error(t('desktopWorkflow.cropFailed'))
      const asset = await gateway.upload(blob)
      if (!signal.aborted && version === epoch.current && selection === selectionVersion.current) onChange(stepID, (existing) => setStepImage(existing, selectedSlot, { ...(stepImage(existing, selectedSlot) ?? blankImage()), asset_id: asset.id, anchor: undefined,
        template_source: { region, window_projection: meta.window_projection, reference_width: meta.desktop_width, reference_height: meta.desktop_height } }))
    })
  }
  const sameFrame = matched && matched.image === snapshot?.blob
  // Core 在参考桌面尺寸变化后拒绝旧坐标；画面中也不能将旧选区伪装成当前坐标。
  const referenceMatches = (value?: { reference_width?: number; reference_height?: number }) => !!snapshot && value?.reference_width === snapshot.metadata.desktop_width && value.reference_height === snapshot.metadata.desktop_height
  const validRegion = previewRegion(source, snapshot?.metadata)
  const picked = scenePoint && scenePoint.context === pointContext
    ? scenePoint.point : undefined
  const point = picked ?? (pointTarget?.kind === 'point' && !pointAnchor && !displayScene && referenceMatches(pointTarget) ? { x: pointX, y: pointY } : undefined)
  const staleOCRScope = !!(snapshot && ocrQuery?.region && !validRegion)
  const restoreWindow = minimized && attachment?.can_restore_window && errorCode !== 'desktop_workflow_not_found'
    ? gateway.restorePreviewWindow : undefined
  const restoreLabel = t('desktopWorkflow.kinds.window_restore')
  const canvasKey = [url, step?.id, activeSlot, selectionMode, ocrEditing].join(':')
  return <section data-tour="automation-preview" data-analysis={!!currentOCR} className={styles['screen-panel']} aria-label={t('desktopWorkflow.screen')}>
    <header className={styles['screen-toolbar']} data-tour="automation-source">
      {headerStart || <Monitor size={16} className={styles['screen-icon']} aria-hidden />}
      {fixedWindow ? <span className={styles['session-select']} title={host?.host.title}>{host?.host.title || t(host ? 'desktopWorkflow.elements.untitledWindow' : 'desktopWorkflow.windows.pickFirst')}</span>
        : <WorkflowSourceSelect className={styles['session-select']} allowClear target={desktopTarget} onSelect={onTargetChange}
          hostSources={hostSources} hostSourceStatus={hostSourceStatus} sessions={sessions} sessionStatus={sessionStatus} />}
      <Tooltip title={<>{t('desktopWorkflow.refresh')}{!!refreshBindings?.length && <kbd className={styles['refresh-shortcut']}>{refreshBindings.join(' / ')}</kbd>}</>}>
        <Button type="text" aria-label={t('desktopWorkflow.refresh')} icon={<RefreshCw size={15} />} disabled={!canRefresh} onClick={() => refreshScreenshot()} />
      </Tooltip>
      {hold && preview && gateway.isTrialHeld?.(hold.request) !== false && <Tooltip title={<>
        <strong>{t('desktopWorkflow.previewStep.release')}</strong><br />
        {t('desktopWorkflow.previewStep.held', { duration: holdDuration })}
      </>}>
        <Button type="text" aria-label={t('desktopWorkflow.previewStep.release')} disabled={busy} icon={<Hand size={16} className={styles['return-control']} />} onClick={() => void perform(async signal => {
          const result = await gateway.executePreviewStep?.(preview, { client_request_id: crypto.randomUUID(), release: hold.request }, signal)
          if (result?.state !== 'released') throw new TermousApiError('归还控制失败', result?.error_code ?? 'desktop_cleanup_uncertain', 409)
          setHold(undefined)
        })} />
      </Tooltip>}
      {step && stepExecution && executeStep && <PreviewStepButton key={`${preview}:${step.id}:${step.kind}`} step={step} settings={stepExecution}
        disabled={!canRefresh || attachment?.state !== 'ready'} localKeyboard={host?.host.kind === 'screen'}
        execute={input => perform(async signal => {
          if (!preview) return
          const selection = selectionVersion.current
          const refresh = await executeStep(preview, input, signal, () => selectionVersion.current === selection)
          signal.throwIfAborted()
          if (refresh === 'expired') setPreviewRevision(value => value + 1)
          else if (refresh === 'refresh') await capturePreview(preview, signal)
        }, { waitForHandoff: false })} />}
      {sceneWindow && <Button size="small" type={displayScene ? 'primary' : 'default'} aria-pressed={displayScene}
        disabled={busy || !preview} onClick={() => {
          setSceneView({ context: viewContext, active: !displayScene })
          if (displayScene !== scenePreview) setPreviewRevision(v => v + 1)
        }}>
        {t('desktopWorkflow.windowScene')}
      </Button>}
      {ocrQuery && <Button size="small" disabled={!preview || busy || ocrBound || ocrEditing || staleOCRScope} onClick={() => {void perform(ocr.test)}}>{t('desktopWorkflow.ocr.test')}</Button>}
      {headerActions && <ConfigProvider componentDisabled={busy}>{headerActions}</ConfigProvider>}
      {headerEnd}
    </header>
    {session && !generation && sessionStatus !== 'loading' && <Alert type="warning" title={t('desktopWorkflow.targetUnavailable')} />}
    {(minimized || error != null) && <Alert type={minimized ? 'info' : 'error'}
      title={minimized ? t('desktopWorkflow.errors.desktop_capture_window_minimized') : workflowError(error, t)}
      description={minimized && error != null && errorCode !== windowMinimizedCode ? workflowError(error, t) : undefined}
      closable={!minimized} onClose={() => setError(undefined)}
      action={restoreWindow ? <Button size="small" type="primary" icon={<Scaling size={14} />} aria-label={restoreLabel}
        disabled={busy} loading={busy} onClick={() => refreshScreenshot(restoreWindow)}>
        {restoreLabel}
      </Button> : <Button size="small" disabled={!canRefresh} onClick={reopenPreview}>{t('desktopWorkflow.refresh')}</Button>} />}
    {showEditingTools && <div className={styles['screen-tools']}>
      {step?.kind === 'pointer.drag' && <Select aria-label={t('desktopWorkflow.target')} value={slot} options={['target', 'end_target'].map((value) => ({ value, label: t(`desktopWorkflow.${value === 'target' ? 'target' : 'endTarget'}`) }))} onChange={setSlot} />}
      {ocrQuery ? <OCRScopeControl region={ocrQuery.region} editing={ocrEditing} stale={staleOCRScope} disabled={busy} canEdit={!!snapshot}
        onEdit={() => setEditingOCR(scopeContext)} onCancel={() => setEditingOCR(undefined)}
        onClear={() => { if (step) onChange(step.id, existing => setStepOCR(existing, activeSlot, { ...ocrQuery, region: undefined, reference_width: undefined, reference_height: undefined })); setEditingOCR(undefined) }} />
        : <PreviewModeControl disabled={!selectable || busy} value={selectionMode} pointDisabled={!step?.kind.startsWith('pointer.')} onChange={value => setMode({ context: modeContext, value })} />}
      {!ocrQuery && <div className={styles['tool-actions']}>
      {target?.asset_id && <ScreenshotTemplatePreview key={target.asset_id} assetID={target.asset_id} gateway={gateway} />}
      <Tooltip title={t('desktopWorkflow.importTemplate')}><Button type="text" size="small" aria-label={t('desktopWorkflow.importTemplate')} icon={<ImagePlus size={15} />} disabled={!selectable || busy} onClick={() => fileInput.current?.click()} /></Tooltip>
      <input ref={fileInput} type="file" accept="image/png,image/jpeg" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) upload(file); event.target.value = '' }} />
      <Tooltip title={t('desktopWorkflow.testMatch')}><Button type="text" size="small" aria-label={t('desktopWorkflow.testMatch')} icon={<ScanSearch size={15} />} disabled={!preview || !target?.asset_id || busy} onClick={() => { void perform(async (signal) => { const value = await gateway.match(preview!, target!, signal); if (!signal.aborted) { setMatched(value); acceptSnapshot({ metadata: value.capture.metadata, blob: value.image }) } }) }} /></Tooltip>
      {matched && <Tooltip title={<>{matched.result.candidates.map((c, i) => <div key={i}>{c.x}, {c.y} ({c.score.toFixed(3)})</div>)}{!sameFrame && <div>{t('desktopWorkflow.frameChanged')}</div>}</>}>
        <span className={styles['match-status']} role="status">{t(`desktopWorkflow.match.${matched.result.state}`)}</span>
      </Tooltip>}
      </div>}
    </div>}
    {url && snapshot ? <ScreenshotCanvas key={canvasKey} url={url} size={snapshot.metadata} mode={selectionMode} editing={showEditingTools && (!ocrQuery || ocrEditing)} disabled={!selectable || busy} busy={busy}
      initialRegion={validRegion} point={point} matches={sameFrame ? matched.result.candidates : undefined} onPoint={selectPoint} onApply={applySelection}
      keepStageHeight={!!currentOCR}
      overlay={currentOCR ? <OCROverlay spans={ocrSpans} selected={selectedOCR} disabled={busy} onSelect={selectOCR} width={currentOCR.observation.width} height={currentOCR.observation.height} /> : undefined}
      emptyHint={ocrEditing ? t('desktopWorkflow.ocr.drawScopeHint') : selectionMode === 'template' && target?.asset_id && !target.template_source ? t('desktopWorkflow.selection.templateSourceMissing') : undefined} />
      : <div className={styles['canvas-scroll']}>
        <div className={styles['screen-empty']} role="status">
          <span>{busy ? <Spin size="small" /> : <Monitor size={30} strokeWidth={1.2} />}</span>
          <strong>{t(fixedWindow ? 'desktopWorkflow.elements.preview' : 'desktopWorkflow.screenPreview')}</strong>
          {!minimized && <p>{t(fixedWindow
            ? busy ? 'desktopWorkflow.windows.capturingPreview' : 'desktopWorkflow.windows.screenshotUnavailable'
            : remote ? 'desktopWorkflow.remote.previewHint' : 'desktopWorkflow.previewHint')}</p>}
        </div>
      </div>}
    {currentOCR && <OCRPreviewPanel observation={currentOCR.observation} spans={ocrSpans} selected={selectedOCR} disabled={busy} bound={ocrBound} onSelect={selectOCR} />}
  </section>
}
