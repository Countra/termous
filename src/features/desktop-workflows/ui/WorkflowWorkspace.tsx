import { Alert, Button } from 'antd'
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DetachedAppearance, ShortcutSettings } from '#common/contracts'
import type { WorkflowGateway, WorkflowExchangeGateway } from '#entities/desktop-workflow'
import { defaultShortcutSettings, normalizeShortcutPlatform, resolveEffectiveShortcutBindings } from '#entities/shortcuts'
import { getTermousBridge } from '#shared/bridge'
import type { AIRuntimeGateway } from '#entities/ai-runtime'
import type { RemoteDesktopAccessProfile, RemoteDesktopSession } from '#entities/remote-desktop'
import { DetachedStatePublisher, finishDetachedMotion, useDetachedOwner } from '#shared/detached-window'
import { DetachedWindowButton, DetachedWindowPlaceholder, detachedWindowStyles as styles } from '#shared/ui'
import { WorkflowController } from '../model/workspace/WorkflowController'
import { workflowFailure } from '../model/workspace/types'
import { useWorkflowHostSources } from '../model/useWorkflowHostSources'
import { useWorkflowData } from '../model/useWorkflowData'
import { WorkflowSurfaceAdapter } from '../model/window/WorkflowSurfaceAdapter'
import { useWorkflowComposition } from '../model/window/useWorkflowComposition'
import { WorkflowWorkspaceView } from './WorkflowWorkspaceView'
import { workflowPreviewRefreshAction } from './editor/useWorkflowPreviewShortcut'

const identity = { module: 'desktop-workflow', instance: 'workspace' }
export interface WorkflowWorkspaceProps {
  exchangeGateway?: WorkflowExchangeGateway
  aiRuntimeGateway?: AIRuntimeGateway; onOpenAnalysisSettings?: () => Promise<void>
  gateway: WorkflowGateway; sessions: RemoteDesktopSession[]; profiles: RemoteDesktopAccessProfile[]
  activeSessionId?: string; headerActions?: ReactNode; appearance?: DetachedAppearance
  shortcutSettings?: ShortcutSettings
  onDirtyChange: (dirty: boolean) => void; onViewDesktop: (session: string) => void | Promise<void>
  onReturnToPage?: () => Promise<boolean>; onDetachedChange?: (detached: boolean) => void
  onWindowReady?: () => void
  active?: boolean; guided?: boolean
  guideView?: { key: number; workflowView?: 'scripts' | 'runs' }
}

export function WorkflowWorkspace({ gateway, exchangeGateway, aiRuntimeGateway, onOpenAnalysisSettings, sessions, activeSessionId, profiles, headerActions, appearance, shortcutSettings,
  onDirtyChange, onViewDesktop, onReturnToPage, onDetachedChange, onWindowReady, active = true, guided, guideView }: WorkflowWorkspaceProps) {
  const { t, i18n } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const placeholder = useRef<HTMLElement>(null)
  const data = useWorkflowData(gateway)
  const { reload, scripts, runs, loading, error: dataError } = data
  const controller = useMemo(() => new WorkflowController(gateway, exchangeGateway, getTermousBridge()?.workflowFiles), [gateway, exchangeGateway])
  const model = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const adapter = useMemo(() => new WorkflowSurfaceAdapter(controller), [controller])
  const publisher = useMemo(() => new DetachedStatePublisher(), [])
  const detachedShortcuts = useMemo<ShortcutSettings>(() => {
    const platform = normalizeShortcutPlatform(getTermousBridge()?.platform)
    const refresh = resolveEffectiveShortcutBindings(shortcutSettings ?? defaultShortcutSettings, platform)
      .find(binding => binding.actionId === workflowPreviewRefreshAction)
    // 独立窗口沿用主窗口解析后的绑定，包括与已有全局快捷键冲突时的让位结果。
    return { ...defaultShortcutSettings, overrides: { [workflowPreviewRefreshAction]: { bindings: [...(refresh?.bindings ?? [])] } } }
  }, [shortcutSettings])
  const waitComposition = useWorkflowComposition()
  const environment = useMemo<DetachedAppearance>(() => appearance ?? {
    theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
    language: i18n?.resolvedLanguage?.startsWith('zh') ? 'zh-CN' : 'en-US',
  }, [appearance, i18n?.resolvedLanguage])
  const windowState = useDetachedOwner(identity, {
    snapshot: () => publisher.snapshot(), command: packet => adapter.handle(packet), retainResponse: packet => adapter.retainResponse(packet),
    prepare: async () => { await waitComposition(); await controller.settleMedia(); adapter.inputSequence = 0 },
    opened: () => { adapter.previews.offer('detached'); onWindowReady?.() },
    returned: () => adapter.previews.offer('embedded'), finishReturn: () => finishDetachedMotion(placeholder.current),
    navigate: () => onReturnToPage?.() ?? Promise.resolve(true), cancelFeedback: () => {},
  }, environment, true)
  const detached = windowState.phase === 'detached' || windowState.phase === 'returning'
  const background = windowState.phase !== 'embedded'
  // 主页面切回桌面后，独立窗口仍通过宿主获取画面来源。
  const { sources: hostSources, status: hostSourceStatus } = useWorkflowHostSources(gateway, active || background)
  const handledGuideView = useRef<number | null>(null)
  useEffect(() => {
    if (!guideView || handledGuideView.current === guideView.key) return
    handledGuideView.current = guideView.key
    if (!guided || !guideView.workflowView || background) return
    // 只切换视图，不创建或选中流程，也不改动草稿、目标与筛选。
    controller.actions.view(guideView.workflowView)
  }, [controller, guided, guideView, background])
  const reveal = windowState.reveal
  useEffect(() => { onDetachedChange?.(background); return () => onDetachedChange?.(false) }, [background, onDetachedChange])
  useEffect(() => { onDirtyChange(model.state.dirty); return () => onDirtyChange(false) }, [model.state.dirty, onDirtyChange])
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => { if (controller.getSnapshot().state.dirty) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [controller])
  useLayoutEffect(() => {
    controller.warmupRuntime = () => aiRuntimeGateway?.warmup() ?? Promise.resolve()
    controller.runtimeStatus = async () => {
      return { service: await aiRuntimeGateway?.serviceStatus() }
    }
    controller.onRuntimeSettings = async () => { await reveal(); await onOpenAnalysisSettings?.() }
    controller.reload = () => { void reload() }; controller.onViewDesktop = async id => { await reveal(); await onViewDesktop(id) }
    // 独立窗口只接收选择目标所需的摘要，不传递连接配置、凭据或媒体票据。
    controller.configure({ activeSessionId, hostSources, hostSourceStatus,
      sessions: sessions.map(({ id, host_name, profile_name, protocol, connection_generation, status }) => ({ id, host_name, profile_name, protocol, connection_generation, status })),
      profiles: profiles.map(({ id, name, protocol }) => ({ id, name, protocol })),
    }, { scripts, runs, loading, dataError: dataError ? workflowFailure(dataError) : undefined })
  }, [controller, hostSources, hostSourceStatus, sessions, activeSessionId, profiles, onViewDesktop, scripts, runs, loading, dataError, reload, reveal, aiRuntimeGateway, onOpenAnalysisSettings])
  useEffect(() => { controller.execution.selectReport(model.state.selectedRun, model.state.view === 'runs') }, [controller, model.state.selectedRun, model.state.view, data.revision])
  useLayoutEffect(() => {
    if (!background) { publisher.clear(); return }
    const update = publisher.update({ state: model.state, execution: model.execution, environment: model.environment,
      scripts: model.scripts, runs: model.runs, loading: model.loading, dataError: model.dataError, target: model.target,
      shortcuts: detachedShortcuts, inputSequence: adapter.inputSequence })
    if (update) windowState.publish(update)
  })
  useEffect(() => {
    if (background) return
    adapter.previews.cancel('detached')
    void adapter.media.reset().catch(() => { console.warn('[termous:workflow] 独立窗口截图观察清理失败，将由预览租约回收') })
  }, [adapter, background])
  useEffect(() => {
    controller.activate()
    return () => {
      adapter.previews.cancel()
      controller.dispose()
      void adapter.media.reset().catch(() => { console.warn('[termous:workflow] 独立窗口截图观察清理失败，将由预览租约回收') })
    }
  }, [adapter, controller])
  return <div ref={root} className={styles.surface} data-tour="automation-workspace" data-tour-detached={detached || undefined}>
    {windowState.error && <Alert className={styles.error} type="warning" showIcon title={t('desktopWorkflow.window.failed')}
      action={<Button size="small" onClick={() => { if (background) void windowState.focus(); else void windowState.open(root.current) }}>{t(background ? 'desktopWorkflow.window.focus' : 'app.retry')}</Button>} />}
    {(!detached || windowState.restoring) && <div className={styles.content} data-motion={windowState.restoring ? 'restoring' : undefined}
      inert={windowState.restoring || windowState.phase === 'opening' && windowState.frozen}>
      <WorkflowWorkspaceView model={model} gateway={adapter.embedded} headerActions={headerActions} onMediaTask={controller.trackMediaTask} active={active && !background} guided={guided}
        windowAction={windowState.available ? <DetachedWindowButton data-tour="automation-window" label={t('desktopWorkflow.window.open')} busy={windowState.phase === 'opening'} onClick={() => void windowState.open(root.current)} /> : undefined} />
    </div>}
    {detached && <DetachedWindowPlaceholder ref={placeholder} capture={windowState.capture} busy={windowState.phase === 'returning'} restoring={windowState.restoring} headerActions={headerActions}
      title={t('desktopWorkflow.window.detached')} description={t('desktopWorkflow.window.description')} returnLabel={t('desktopWorkflow.window.returnHere')} focusLabel={t('desktopWorkflow.window.focus')}
      onReturn={() => void windowState.returnWindow(true)} onFocus={() => void windowState.focus()} />}
  </div>
}
