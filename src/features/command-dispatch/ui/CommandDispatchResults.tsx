import { Tooltip } from 'antd'
import { ArrowUpRight, Boxes, CircleStop, ClipboardCopy, History, FolderCog, LoaderCircle, OctagonX, SquareTerminal, TriangleAlert } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { describeCommandEnvironment, type AppTheme, type TerminalSettings } from '#common/contracts'
import type { CommandDispatchTarget } from '#entities/command-dispatch'
import type { Session } from '#entities/session'
import { SessionTabStrip, uiStyles } from '#shared/ui'
import {
  commandDispatchExitCodeDisplay,
  isCommandDispatchTargetTerminal,
  isCommandDispatchTaskTerminal,
  type CommandDispatchTaskViewState,
} from '../model/commandDispatchTaskState'
import { useCommandDispatchTargetOutput } from '../runtime/commandDispatchContext'
import { CommandOutputViewport } from './CommandOutputViewport'
import styles from './CommandDispatchResults.module.scss'

const tooltipClassNames = { root: `${uiStyles.tooltip} termous-tooltip` }

interface CommandDispatchResultsProps {
  state: CommandDispatchTaskViewState
  sessions: Session[]
  activeResultSessionId: string
  terminalSettings: TerminalSettings
  theme: AppTheme
  resolveSessionTitle: (session: Session) => string
  onSelectResult: (sessionId: string) => void
  onInterruptTarget: (sessionId: string) => void
  onInterruptTask: () => void
  onReuseCommand: (command: string) => void
  onJumpToSession: (sessionId: string) => void
}

export function CommandDispatchResults({
  state,
  sessions,
  activeResultSessionId,
  terminalSettings,
  theme,
  resolveSessionTitle,
  onSelectResult,
  onInterruptTarget,
  onInterruptTask,
  onReuseCommand,
  onJumpToSession,
}: CommandDispatchResultsProps) {
  const { t } = useTranslation()
  const resultId = useId()
  const task = state.task
  const activeTarget = task?.targets.find(target => target.session_id === activeResultSessionId)
  const executionMode = activeTarget?.execution_mode ?? task?.execution_mode
  const context = activeTarget?.environment
  const modeLabel = executionMode ? t(`commandDispatch.environment.${executionMode}`) : ''
  const label = context ? context.name || t('commandDispatch.environment.temporary') : modeLabel
  const ContextIcon = context ? FolderCog : executionMode === 'isolated' ? Boxes : SquareTerminal
  const summary = context && describeCommandEnvironment(context, t('commandDispatch.environment.temporary'))
  const details = [modeLabel, summary, activeTarget?.endpoint,
    activeTarget?.preparation_stage && t(`commandDispatch.environment.stage.${activeTarget.preparation_stage}`),
    activeTarget && targetStatusLabel(activeTarget, t)].filter(Boolean).join('\n')
  const running = task && !isCommandDispatchTaskTerminal(task.status)
  const interruptLabel = state.interruptingTask ? t('commandDispatch.interrupting')
    : t(task?.total_targets === 1 ? 'commandDispatch.interrupt' : 'commandDispatch.interruptAll')
  const InterruptIcon = task && task.total_targets > 1 ? OctagonX : CircleStop
  const activeIndex = task?.targets.findIndex(target => target.session_id === activeResultSessionId) ?? -1
  const resultUnknown = state.errorCode === 'COMMAND_DISPATCH_RESULT_UNKNOWN'
  const emptyTitle = resultUnknown
    ? t('commandDispatch.resultNotConfirmed')
    : state.errorMessage
      ? t('commandDispatch.startFailed')
      : t(state.recovering ? 'commandDispatch.recovering' : 'commandDispatch.ready')
  const emptyDescription = resultUnknown
    ? t('commandDispatch.resultUnknown')
    : state.errorMessage || t(state.recovering ? 'commandDispatch.recoveryHint' : 'commandDispatch.noResults')
  const outputActions = activeTarget ? (
    <div className={styles['output-actions']}>
      {label && (
        <Tooltip title={<span className={styles.summary}>{details}</span>} classNames={tooltipClassNames} trigger={['hover', 'focus']}>
          <span className={styles.context} tabIndex={0} data-configured={!!context}>
            <ContextIcon size={13} aria-hidden="true" />
            <span>{label}</span>
          </span>
        </Tooltip>
      )}
      {task ? <OutputWarning taskId={task.id} sessionId={activeTarget.session_id} /> : null}
      {!isCommandDispatchTargetTerminal(activeTarget.status) && task?.interruptible && task.total_targets > 1 ? (
        <Tooltip title={t('commandDispatch.interruptTarget', { name: targetTitle(activeTarget, sessions, resolveSessionTitle) })} classNames={tooltipClassNames} trigger={['hover', 'focus']}>
          <button
            type="button"
            className={styles['stop-task']}
            disabled={state.interruptingTask || state.interruptingSessionIds.has(activeTarget.session_id)}
            aria-label={t('commandDispatch.interruptTarget', { name: targetTitle(activeTarget, sessions, resolveSessionTitle) })}
            onClick={() => onInterruptTarget(activeTarget.session_id)}
          ><CircleStop size={14} aria-hidden="true" /></button>
        </Tooltip>
      ) : null}
      <Tooltip title={t('commandDispatch.openOriginalTerminal')} classNames={tooltipClassNames} trigger={['hover', 'focus']}>
        <button
          type="button"
          className={styles['icon-action']}
          aria-label={t('commandDispatch.openOriginalTerminal')}
          disabled={!sessions.some(session => session.id === activeTarget.session_id)}
          onClick={() => onJumpToSession(activeTarget.session_id)}
        >
          <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  ) : null
  return (
    <section className={styles.results} aria-label={t('commandDispatch.results')}>
      {task?.targets.length ? (
        <>
          <header className={styles['task-head']}>
            <History aria-hidden="true" className={styles.prompt} size={15} />
            <Tooltip title={task.command} classNames={tooltipClassNames}>
              <code className={styles['task-command']}>{task.command}</code>
            </Tooltip>
            <Tooltip title={t('commandDispatch.progress', { completed: task.completed_targets, total: task.total_targets })} classNames={tooltipClassNames}>
              <span className={styles['task-status']} data-status={task.status}>
                {running && <LoaderCircle aria-hidden="true" className={styles.loading} size={12} />}
                {t(`commandDispatch.status.${task.status}`)}
                {task.total_targets > 1 && <span className={styles.progress}>{task.completed_targets}/{task.total_targets}</span>}
              </span>
            </Tooltip>
            <Tooltip title={t('commandDispatch.reuseCommand')} classNames={tooltipClassNames} trigger={['hover', 'focus']}>
              <button
                type="button"
                className={styles['icon-action']}
                aria-label={t('commandDispatch.reuseCommand')}
                disabled={state.starting}
                onClick={() => onReuseCommand(task.command)}
              >
                <ClipboardCopy size={14} aria-hidden="true" />
              </button>
            </Tooltip>
            {running && task.interruptible ? (
              <Tooltip title={interruptLabel} classNames={tooltipClassNames} trigger={['hover', 'focus']}>
                <button
                  type="button"
                  className={styles['stop-task']}
                  aria-label={interruptLabel}
                  disabled={state.interruptingTask}
                  onClick={onInterruptTask}
                >
                  {state.interruptingTask
                    ? <LoaderCircle className={styles.loading} size={14} aria-hidden="true" />
                    : <InterruptIcon size={14} aria-hidden="true" />}
                </button>
              </Tooltip>
            ) : null}
          </header>
          <SessionTabStrip
            className={styles['target-strip']}
            tabsClassName={styles['target-tabs']}
            ariaLabel={t('commandDispatch.results')}
            activeId={activeResultSessionId}
            contentKey={task.id + ':' + task.targets.map(target => target.session_id).join(',')}
            scrollLeftLabel={t('commandDispatch.scrollResultsLeft')}
            scrollRightLabel={t('commandDispatch.scrollResultsRight')}
            trailing={outputActions}
          >
            {task.targets.map((target, index) => (
              <Tooltip
                key={target.session_id}
                title={<>{targetTitle(target, sessions, resolveSessionTitle)}<br />{target.endpoint}<br />{targetStatusLabel(target, t)}</>}
                classNames={tooltipClassNames}
                trigger={['hover', 'focus']}
              >
                <button
                  id={`${resultId}-target-${index}`}
                  type="button"
                  className={styles['target-tab']}
                  role="tab"
                  aria-selected={target.session_id === activeResultSessionId}
                  aria-controls={`${resultId}-output`}
                  tabIndex={target.session_id === activeResultSessionId ? 0 : -1}
                  data-session-tab-id={target.session_id}
                  data-command-dispatch-target={target.session_id}
                  onClick={() => onSelectResult(target.session_id)}
                >
                  <i className={`${styles.dot} ${statusClassName(target.status)}`} aria-hidden="true" />
                  <span>{targetTitle(target, sessions, resolveSessionTitle)}</span>
                  <ExitCode target={target} />
                  <span className={styles['target-status-a11y']}>{targetStatusLabel(target, t)}</span>
                </button>
              </Tooltip>
            ))}
          </SessionTabStrip>
          <section
            id={`${resultId}-output`}
            className={styles['mirror-body']}
            role="tabpanel"
            aria-labelledby={activeIndex >= 0 ? `${resultId}-target-${activeIndex}` : undefined}
          >
            {activeTarget ? (
              <>
                <CommandOutputViewport
                  taskId={task.id}
                  sessionId={activeTarget.session_id}
                  executionMode={executionMode}
                  terminalSettings={terminalSettings}
                  appTheme={theme}
                />
                <OutputFeedback taskId={task.id} target={activeTarget} />
              </>
            ) : null}
          </section>
        </>
      ) : (
        <div className={styles['empty-state']} aria-live="polite" aria-atomic="true" data-command-dispatch-empty="results">
          <span className={styles['empty-icon']} data-error={Boolean(state.errorMessage) || resultUnknown} aria-hidden="true">
            {state.errorMessage || resultUnknown ? <TriangleAlert size={19} />
              : state.recovering ? <LoaderCircle className={styles.loading} size={19} /> : <SquareTerminal size={19} />}
          </span>
          <strong>{emptyTitle}</strong>
          <p>{emptyDescription}</p>
        </div>
      )}
    </section>
  )
}

// 输出流的提示独立订阅，避免每个数据块都重绘会话标签和任务操作。
function OutputWarning({ taskId, sessionId }: { taskId: string; sessionId: string }) {
  const { t } = useTranslation()
  const output = useCommandDispatchTargetOutput(taskId, sessionId)
  const warning = output.truncated ? t('commandDispatch.outputTruncated')
    : output.gapReason ? t('commandDispatch.outputGap') : ''
  if (!warning) return null
  return (
    <Tooltip title={warning} classNames={tooltipClassNames} trigger={['hover', 'focus']}>
      <span className={styles['output-warning']} role="status" tabIndex={0}>
        <TriangleAlert size={14} aria-hidden="true" />
        <span className={styles['warning-message']}>{warning}</span>
      </span>
    </Tooltip>
  )
}

function OutputFeedback({ taskId, target }: { taskId: string; target: CommandDispatchTarget }) {
  const { t } = useTranslation()
  const output = useCommandDispatchTargetOutput(taskId, target.session_id)
  if (output.data.length || output.truncated || output.gapReason) return null
  const stage = target.preparation_stage
  const pending = stage === 'ready' || stage === 'validating'
  const terminal = isCommandDispatchTargetTerminal(target.status)
  const notSent = target.command_committed === false || stage === 'aborted'
  // 无正文时给出实际失败原因，避免预检已中止却继续显示等待输出。
  if (terminal && !notSent && target.output_stream.next_offset !== '0') return null
  const text = terminal ? targetStatusLabel(target, t)
    : pending ? t(`commandDispatch.environment.stage.${stage}`)
    : target.status === 'queued' ? t('commandDispatch.targetStatus.queued') : t('commandDispatch.waitingOutput')
  return (
    <div className={styles.feedback} aria-live="polite">
      <span className={statusClassName(target.status)}>
        {notSent ? t('commandDispatch.environment.notCommitted') : text}
      </span>
      {notSent && <span>{text}</span>}
    </div>
  )
}

function ExitCode({ target }: { target: CommandDispatchTarget }) {
  const { t } = useTranslation()
  const display = commandDispatchExitCodeDisplay(target)
  if (display?.kind === 'unknown') {
    return (
      <span
        className={styles['exit-code']}
        data-exit-code-status="unknown"
      >
        <span aria-hidden="true">—</span>
        <span className={styles['exit-code-a11y']}>
          {t('commandDispatch.exitCodeUnavailable')}
        </span>
      </span>
    )
  }
  if (display?.kind !== 'known') return null
  return (
    <span
      className={styles['exit-code']}
      data-exit-code-status={display.code === 0 ? 'success' : 'failure'}
    >
      <span aria-hidden="true">{display.code}</span>
      <span className={styles['exit-code-a11y']}>
        {t('commandDispatch.exitCode', { code: display.code })}
      </span>
    </span>
  )
}

function targetTitle(
  target: CommandDispatchTarget,
  sessions: Session[],
  resolveSessionTitle: (session: Session) => string,
) {
  const session = sessions.find((item) => item.id === target.session_id)
  return target.session_name
    || target.host_name
    || (session ? resolveSessionTitle(session) : target.session_id)
}

function statusClassName(status: CommandDispatchTarget['status']) {
  return styles[`status-${status.replace(/_/g, '-')}`]
}

function targetStatusLabel(
  target: CommandDispatchTarget,
  t: ReturnType<typeof useTranslation>['t'],
) {
  return target.error_message
    || target.status_message
    || t(`commandDispatch.targetStatus.${target.status}`, { defaultValue: target.status })
}
