import {
  RemoteDesktopWorkspace,
  type RemoteDesktopWorkspaceProps,
} from '#widgets/remote-desktop-workspace'
import { ArrowLeft, Workflow } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { WorkflowGateway, WorkflowExchangeGateway } from '#entities/desktop-workflow'
import type { AIRuntimeGateway } from '#entities/ai-runtime'
import type { DetachedAppearance, ShortcutSettings } from '#common/contracts'
import type { RemoteDesktopAccessProfile } from '#entities/remote-desktop'
import { WorkflowWorkspace } from '#features/desktop-workflows'
import { useRemoteDesktopRuntime } from '#features/remote-desktop'
import styles from './RemoteDesktopPage.module.scss'

export type RemoteDesktopPageProps = Omit<RemoteDesktopWorkspaceProps, 'active' | 'tools' | 'toolsButtonRef'> & {
  aiRuntimeGateway?: AIRuntimeGateway
  onOpenAnalysisSettings?: () => Promise<void>
  workflow: WorkflowGateway
  workflowExchange?: WorkflowExchangeGateway
  profiles: RemoteDesktopAccessProfile[]
  onDirtyChange: (dirty: boolean) => void
  active?: boolean
  appearance?: DetachedAppearance
  workflowShortcuts?: ShortcutSettings
  workflowResetKey?: number
  onReturnToPage?: () => Promise<boolean>
  onDetachedChange?: (detached: boolean) => void
  guideIntent?: { key: number; view: 'desktops' | 'workflow'; workflowView?: 'scripts' | 'runs' }
  guided?: boolean
}

export function RemoteDesktopPage({ workflow, workflowExchange, aiRuntimeGateway, onOpenAnalysisSettings, profiles, onDirtyChange, active = true, appearance, workflowShortcuts, workflowResetKey, onReturnToPage, onDetachedChange, guideIntent, guided, ...props }: RemoteDesktopPageProps) {
  const { t } = useTranslation()
  const runtime = useRemoteDesktopRuntime()
  const [view, setView] = useState<'desktops' | 'workflow'>('desktops')
  const [workflowOpened, setWorkflowOpened] = useState(false)
  const entry = useRef<HTMLButtonElement>(null)
  const automation = useRef<HTMLDivElement>(null)
  const handledGuideIntent = useRef<number | null>(null)
  useEffect(() => {
    if (!guideIntent || handledGuideIntent.current === guideIntent.key) return
    handledGuideIntent.current = guideIntent.key
    if (!guided) return
    if (guideIntent.view === 'workflow') setWorkflowOpened(true)
    setView(guideIntent.view)
  }, [guideIntent, guided])
  useEffect(() => {
    if (!active) return
    if (view === 'workflow') automation.current?.focus({ preventScroll: true })
    else if (workflowOpened) entry.current?.focus({ preventScroll: true })
  }, [view, workflowOpened, active])
  return <div className={styles.page}>
    <div id="remote-desktop-desktops" className={styles.content} hidden={view !== 'desktops'} inert={view !== 'desktops'}>{active && <RemoteDesktopWorkspace {...props} active={view === 'desktops'} profiles={profiles} toolsButtonRef={entry} tools={[
      { key: 'automation', label: t('desktopWorkflow.workflow'), icon: <Workflow size={17} />, onClick: () => { setWorkflowOpened(true); setView('workflow') } },
    ]} />}</div>
    {workflowOpened && <div ref={automation} id="remote-desktop-workflow" className={styles.content} role="region" aria-label={t('desktopWorkflow.workflow')} tabIndex={-1} hidden={view !== 'workflow'} inert={view !== 'workflow'}><WorkflowWorkspace key={workflowResetKey} gateway={workflow} sessions={runtime.sessions} activeSessionId={runtime.activeSessionId ?? undefined} profiles={profiles} onDirtyChange={onDirtyChange}
      exchangeGateway={workflowExchange} aiRuntimeGateway={aiRuntimeGateway} onOpenAnalysisSettings={onOpenAnalysisSettings} active={active && view === 'workflow'} guided={guided}
      onWindowReady={() => setView('desktops')}
      guideView={guideIntent?.view === 'workflow' ? guideIntent : undefined} appearance={appearance} shortcutSettings={workflowShortcuts} onDetachedChange={onDetachedChange} onReturnToPage={async () => {
        if (onReturnToPage && !await onReturnToPage()) return false
        setView('workflow'); return true
      }} headerActions={
      <button type="button" className={styles['workspace-link']} aria-controls="remote-desktop-desktops" onClick={() => setView('desktops')}><ArrowLeft size={14} aria-hidden="true" />{t('desktopWorkflow.backToDesktop')}</button>
    } onViewDesktop={async (id) => {
      if (onReturnToPage && !await onReturnToPage()) return
      const session = runtime.sessions.find((item) => item.id === id)
      if (session?.automation_host_id) await runtime.automation?.show(id, session.connection_generation, session.automation_host_id)
      runtime.selectSession(id); setView('desktops')
    }} /></div>}
  </div>
}
