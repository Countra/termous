import { Alert } from 'antd'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import type { DetachedAppearance } from '#common/contracts'
import { DetachedStatePublisher, finishDetachedMotion, useDetachedOwner } from '#shared/detached-window'
import { AgentWorkspaceHost } from './AgentWorkspaceHost.tsx'
import { AgentSurfaceView } from './AgentSurfaceView.tsx'
import { AgentWindowButton } from './AgentWindowButton.tsx'
import { AgentDetachedPlaceholder } from './AgentDetachedPlaceholder.tsx'
import { AgentSurfaceFeedback } from './AgentSurfaceFeedback.tsx'
import { AgentFeedbackStore } from '../model/surface/agentFeedback.ts'
import { AgentSurfaceAdapter } from '../model/surface/agentSurfaceAdapter.ts'
import { AgentSurfaceMessageCache, projectAgentSurface } from '../model/surface/agentSurfaceProjection.ts'
import { discardAgentSessionPresentation, waitForAgentComposition, type AgentPresentation } from '../model/surface/agentPresentation.ts'
import type { AgentSurfaceModel } from '../model/surface/agentSurfaceModel.ts'
import { detachedWindowStyles as styles } from '#shared/ui'

const identity = { module: 'agent', instance: 'workspace' }
type Props = Omit<ComponentProps<typeof AgentWorkspaceHost>, 'renderSurface' | 'feedback'> & {
  onReturnToPage?: () => Promise<boolean>
  onDetachedChange?: (detached: boolean) => void
  appearance?: DetachedAppearance
}

export function AgentPage({ onReturnToPage, onDetachedChange, appearance, ...props }: Props) {
  const { t, i18n } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const placeholder = useRef<HTMLElement>(null)
  const feedback = useMemo(() => new AgentFeedbackStore(), [])
  const notices = useSyncExternalStore(feedback.subscribe, feedback.getSnapshot, feedback.getSnapshot)
  const translate = useRef(t)
  translate.current = t
  const adapter = useMemo(() => new AgentSurfaceAdapter(feedback, () => translate.current('agent.attachments.failed')), [feedback])
  const publisher = useMemo(() => new DetachedStatePublisher(), [])
  const presentation = useRef<AgentPresentation>({})
  const removedDuringHandoff = useRef(new Set<string>())
  const environment = useMemo<DetachedAppearance>(() => appearance ?? {
    theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
    language: i18n?.resolvedLanguage?.startsWith('zh') ? 'zh-CN' : 'en-US',
  }, [appearance, i18n?.resolvedLanguage])
  const window = useDetachedOwner(identity, {
    snapshot: () => publisher.snapshot(), command: packet => adapter.handle(packet),
    retainResponse: packet => adapter.retainResponse(packet),
    prepare: async () => { await waitForAgentComposition(root.current); feedback.cancel(); adapter.inputSequence = 0 },
    returned: value => {
      if (value && typeof value === 'object') presentation.current = value as AgentPresentation
      // 独立窗口可能带回删除前的交互快照，回收后不能复活已删除会话的展开状态。
      for (const id of removedDuringHandoff.current) discardAgentSessionPresentation(presentation.current, id)
      removedDuringHandoff.current.clear()
    },
    finishReturn: () => finishDetachedMotion(placeholder.current),
    navigate: () => onReturnToPage?.() ?? Promise.resolve(true), cancelFeedback: () => feedback.cancel(),
  }, environment, !props.remote)
  const detached = window.phase === 'detached' || window.phase === 'returning'
  const onSessionDeleted = (sessionId: string) => {
    discardAgentSessionPresentation(presentation.current, sessionId)
    if (window.phase !== 'embedded') removedDuringHandoff.current.add(sessionId)
    props.onSessionDeleted?.(sessionId)
  }
  useEffect(() => { onDetachedChange?.(detached); return () => onDetachedChange?.(false) }, [detached, onDetachedChange])
  const focus = window.focus
  useEffect(() => {
    if (detached && (props.launchIntent || props.notificationSessionId)) void focus()
  }, [detached, props.launchIntent, props.notificationSessionId, focus])
  const renderSurface = useCallback((model: AgentSurfaceModel) => <SurfacePublication model={model}
    adapter={adapter} publisher={publisher} feedback={feedback} presentation={presentation.current} publish={window.publish}
    publishing={window.phase !== 'embedded'}>
    {(!detached || window.restoring) && <div className={styles.content} data-motion={window.restoring ? 'restoring' : undefined}
      inert={window.restoring || window.phase === 'opening' && window.frozen}>
        <AgentSurfaceView model={model} presentation={presentation.current} interactive={!window.restoring}
          windowAction={window.available ? <AgentWindowButton busy={window.phase === 'opening'} onClick={() => void window.open(root.current)} /> : undefined} />
        <AgentSurfaceFeedback value={notices} onAnswer={(id, accepted) => feedback.answer(id, accepted)} onDismiss={(id, version) => feedback.dismiss(id, version)} />
      </div>}
    {detached && <AgentDetachedPlaceholder ref={placeholder} capture={window.capture} busy={window.phase === 'returning'}
      restoring={window.restoring} onReturn={() => void window.returnWindow(true)} onFocus={() => void window.focus()} />}
  </SurfacePublication>, [adapter, detached, feedback, notices, publisher, window])
  const openSettings = () => { void window.reveal(); props.onOpenSettings?.() }
  const openModelSettings = () => { void window.reveal(); props.onOpenModelSettings?.() }
  return <div className={styles.surface} ref={root} data-tour="agent-workspace">
    {window.error && <Alert className={styles.error} type="warning" showIcon closable title={t('agent.window.failed')} />}
    <AgentWorkspaceHost {...props} active={props.active || detached || window.phase === 'opening'}
      onSessionDeleted={onSessionDeleted}
      backgroundActive={detached}
      feedback={feedback} onOpenSettings={props.onOpenSettings ? openSettings : undefined}
      onOpenModelSettings={props.onOpenModelSettings ? openModelSettings : undefined} renderSurface={renderSurface} />
  </div>
}

function SurfacePublication({ model, adapter, publisher, feedback, presentation, publish, publishing, children }: {
  model: AgentSurfaceModel; adapter: AgentSurfaceAdapter; publisher: DetachedStatePublisher; feedback: AgentFeedbackStore;
  presentation: AgentPresentation; publish: (value: unknown) => void; publishing: boolean; children: import('react').ReactNode
}) {
  // 收回独立窗口时一并释放其序列化缓存，不让主窗口长期保留第二份历史。
  const messageCache = useMemo(() => publishing ? new AgentSurfaceMessageCache() : undefined, [publishing])
  useLayoutEffect(() => {
    adapter.model = model
    // 嵌入和远控页面无需序列化整段历史；收回后及时释放独立窗口的投影副本。
    if (!publishing) { publisher.clear(); return }
    const update = publisher.update({ ...projectAgentSurface(model, messageCache), inputSequence: adapter.inputSequence,
      feedback: feedback.getSnapshot(), presentation: structuredClone(presentation) })
    if (update) publish(update)
  })
  return children
}
