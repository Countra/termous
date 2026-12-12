import { SquareTerminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCallback, useLayoutEffect, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import {
  ConnectionProgress,
  TerminalSearchPanel,
  TerminalSplitWorkspace,
  type TerminalDragPoint,
  type TerminalSplitWorkspaceHandle,
  type TerminalAIReferenceProps,
} from '#features/terminal'
import { ConnectionEmptyState, StatusBadge } from '#shared/ui'
import type { AppTheme as ThemeMode } from '#common/contracts'
import type { Session } from '#entities/session'
import type { WorkbenchTerminalConnection, WorkbenchTerminalSearchState } from '../model/workbenchTerminalTypes'
import { WorkbenchCommandDock } from './WorkbenchCommandDock'
import { WorkbenchTerminalStatusBar } from './WorkbenchTerminalStatusBar'
import styles from './WorkbenchPage.module.scss'

interface WorkbenchTerminalPanelProps extends TerminalAIReferenceProps {
  sessionTabs: ReactNode
  commandDock: ReactNode
  commandDockOpen: boolean
  commandDockHeight: number
  sessions: Session[]
  activeSession: Session | null
  workspaceActive: boolean
  themeMode: ThemeMode
  terminalSplitRef: RefObject<TerminalSplitWorkspaceHandle | null>
  sessionBadgeStatus: ComponentProps<typeof StatusBadge>['status']
  sessionStatusLabel: string
  hasConnectionProgress: boolean
  showRecentConnectionProgress: boolean
  selectedHostAvailable: boolean
  actionBusy: boolean
  dragSessionId: string | null
  dragPoint: TerminalDragPoint | null
  search: WorkbenchTerminalSearchState
  sessionPositionLabel: string
  connection?: WorkbenchTerminalConnection
  sessionStateLabel: string
  onOpenConnectionLauncher: () => void
  onOpenAgentSettings?: () => void
  onSearchQueryChange: (query: string) => void
  onSearchPrevious: () => void
  onSearchNext: () => void
  onToggleSearchCase: () => void
  onToggleSearchRegex: () => void
  onCloseSearch: () => void
  onSelectSession: (sessionId: string) => void
  onReconnectSession: (session: Session) => Promise<void>
  onSearchSession: (sessionId: string, initialQuery?: string) => void
  onTerminalCleared: (sessionId: string) => void
  onOpenFilesAtPath: (session: Session, path: string) => void
  onCloseSession: (sessionId: string) => Promise<boolean>
  onCommandDockHeightChange: (height: number) => void
  onToggleCommandDock: () => void
}

export function WorkbenchTerminalPanel({
  sessionTabs,
  commandDock,
  commandDockOpen,
  commandDockHeight,
  sessions,
  activeSession,
  workspaceActive,
  themeMode,
  terminalSplitRef,
  sessionBadgeStatus,
  sessionStatusLabel,
  hasConnectionProgress,
  showRecentConnectionProgress,
  selectedHostAvailable,
  actionBusy,
  dragSessionId,
  dragPoint,
  search,
  sessionPositionLabel,
  connection,
  sessionStateLabel,
  onOpenConnectionLauncher,
  onOpenAgentSettings,
  getAgentReferenceSnapshot,
  onReferenceTerminalSelection,
  onSearchQueryChange,
  onSearchPrevious,
  onSearchNext,
  onToggleSearchCase,
  onToggleSearchRegex,
  onCloseSearch,
  onSelectSession,
  onReconnectSession,
  onSearchSession,
  onTerminalCleared,
  onOpenFilesAtPath,
  onCloseSession,
  onCommandDockHeightChange,
  onToggleCommandDock,
}: WorkbenchTerminalPanelProps) {
  const { t } = useTranslation()
  const [viewport, setViewport] = useState<{ cols: number; rows: number }>()
  // 切换会话时先使用 PTY 快照，迟到的快照不覆盖当前视口的实测值。
  useLayoutEffect(() => {
    setViewport(undefined)
  }, [activeSession?.id])
  const onResize = useCallback((cols: number, rows: number) => {
    setViewport(current => current?.cols === cols && current.rows === rows ? current : { cols, rows })
  }, [])

  return (
    <div className={styles['terminal-workspace']}>
      <div className={styles['terminal-card']}>
        <div className={`${styles['terminal-toolbar']} terminal-toolbar`} data-tour="workbench-terminal">
          {sessionTabs}
          {activeSession && (
            <StatusBadge
              className={styles['terminal-toolbar-status']}
              status={sessionBadgeStatus}
              label={sessionStatusLabel}
            />
          )}
        </div>
        <div className={[
          styles['terminal-progress-slot'],
          hasConnectionProgress ? styles['is-active'] : '',
        ].filter(Boolean).join(' ')}>
          <ConnectionProgress session={activeSession} showReady={showRecentConnectionProgress} />
        </div>
        <TerminalSplitWorkspace
          ref={terminalSplitRef}
          sessions={sessions}
          activeSession={activeSession}
          workspaceActive={workspaceActive}
          themeMode={themeMode}
          onOpenAgentSettings={onOpenAgentSettings}
          getAgentReferenceSnapshot={getAgentReferenceSnapshot}
          onReferenceTerminalSelection={onReferenceTerminalSelection}
          placeholder={selectedHostAvailable ? t('workbench.terminalReady') : t('workbench.terminalHint')}
          emptyState={sessions.length === 0 ? (
            <ConnectionEmptyState
              icon={<SquareTerminal size={20} aria-hidden="true" />}
              title={t('workbench.emptyTerminalTitle')}
              description={t('workbench.emptyTerminalHint')}
              disabled={actionBusy}
              onConnect={onOpenConnectionLauncher}
            />
          ) : undefined}
          actionBusy={actionBusy}
          dragSessionId={dragSessionId}
          dragPoint={dragPoint}
          searchPanel={
            search.open && search.sessionId === activeSession?.id ? (
              <TerminalSearchPanel
                value={search.query}
                caseSensitive={search.caseSensitive}
                regex={search.regex}
                result={search.result}
                onChange={onSearchQueryChange}
                onPrevious={onSearchPrevious}
                onNext={onSearchNext}
                onToggleCase={onToggleSearchCase}
                onToggleRegex={onToggleSearchRegex}
                onClose={onCloseSearch}
              />
            ) : null
          }
          onSelectSession={onSelectSession}
          onResize={onResize}
          onReconnectSession={(session) => void onReconnectSession(session)}
          onSearchSession={onSearchSession}
          onTerminalCleared={onTerminalCleared}
          onOpenFilesAtPath={onOpenFilesAtPath}
          onCloseSession={(session) => void onCloseSession(session.id)}
        />
        <WorkbenchCommandDock open={commandDockOpen} height={commandDockHeight} onHeightChange={onCommandDockHeightChange}>
          {commandDock}
        </WorkbenchCommandDock>
        {workspaceActive && (
          <WorkbenchTerminalStatusBar
            session={activeSession}
            status={sessionBadgeStatus}
            stateLabel={sessionStateLabel}
            position={sessionPositionLabel}
            connection={connection}
            size={viewport}
            commandDockOpen={commandDockOpen}
            onToggleCommandDock={onToggleCommandDock}
          />
        )}
      </div>
    </div>
  )
}
