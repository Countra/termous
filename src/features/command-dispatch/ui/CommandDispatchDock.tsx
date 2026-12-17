import { App as AntdApp } from 'antd'
import { Layers, ListChecks, Monitor, SquareTerminal } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { AppTheme, TerminalSettings } from '#common/contracts'
import type { CommandDispatchScope } from '#entities/command-dispatch'
import { sessionCommandMode, type Session } from '#entities/session'
import type { Host } from '#entities/host'
import { TermousApiError } from '#shared/api'
import {
  buildCommandDispatchSessionOptions,
  commandDispatchUTF8ByteLength,
  containsCommandLineBreak,
  maximumCommandDispatchBytes,
  maximumCommandDispatchTargets,
  pruneCommandDispatchSelection,
  resolveCommandDispatchTargetIds,
} from '../model/commandDispatchSelection'
import { useCommandDispatchRuntime } from '../runtime/commandDispatchContext'
import { CommandDispatchTargetPicker } from './CommandDispatchTargetPicker'
import { CommandDispatchResults } from './CommandDispatchResults'
import { CommandDispatchComposer } from './CommandDispatchComposer'
import { CommandDispatchHistory } from './CommandDispatchHistory'
import { useCommandEnvironment } from '../model/useCommandEnvironment'
import { environmentSessionKey, supportsMode } from '../model/commandEnvironment'
import { CommandEnvironmentPicker } from './CommandEnvironmentPicker'
import type { CommandEnvironmentDirectory } from './environment/catalog'
import styles from './CommandDispatchDock.module.scss'

const scopeIcons = { current: Monitor, selected: ListChecks, all: Layers }

interface CommandDispatchDockProps {
  directory: CommandEnvironmentDirectory
  sessions: Session[]
  hosts: Host[]
  activeSession: Session | null
  terminalSettings: TerminalSettings
  theme: AppTheme
  resolveSessionTitle: (session: Session) => string
  onJumpToSession: (sessionId: string) => void
}

export function CommandDispatchDock({
  directory,
  sessions,
  hosts,
  activeSession,
  terminalSettings,
  theme,
  resolveSessionTitle,
  onJumpToSession,
}: CommandDispatchDockProps) {
  const { t } = useTranslation()
  const { message } = AntdApp.useApp()
  const runtime = useCommandDispatchRuntime()
  const { state } = runtime
  const [scope, setScope] = useState<CommandDispatchScope>('current')
  const [selectedSessionIds, setSelectedSessionIds] = useState<Set<string>>(() => new Set())
  const [command, setCommand] = useState('')
  const [switching, setSwitching] = useState(false)
  const [activeResultSessionId, setActiveResultSessionId] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const taskIdentityRef = useRef('')
  const targetOptions = useMemo(
    () => buildCommandDispatchSessionOptions(sessions, hosts, resolveSessionTitle),
    [hosts, resolveSessionTitle, sessions],
  )

  useEffect(() => {
    setSelectedSessionIds((current) => {
      const next = pruneCommandDispatchSelection(current, sessions)
      return equalSet(current, next) ? current : next
    })
  }, [sessions])

  const targetSessionIds = useMemo(() => resolveCommandDispatchTargetIds({
    scope,
    sessions,
    activeSessionId: activeSession?.id,
    selectedSessionIds,
  }), [activeSession?.id, scope, selectedSessionIds, sessions])

  const task = state.task
  useEffect(() => {
    if (!task) {
      taskIdentityRef.current = ''
      setActiveResultSessionId('')
      return
    }
    const currentExists = task.targets.some((target) => (
      target.session_id === activeResultSessionId
    ))
    if (taskIdentityRef.current !== task.id || !currentExists) {
      taskIdentityRef.current = task.id
      setActiveResultSessionId(task.targets[0]?.session_id ?? '')
    }
  }, [activeResultSessionId, task])

  const targets = useMemo(() => sessions.filter(session => targetSessionIds.includes(session.id)), [sessions, targetSessionIds])
  const environment = useCommandEnvironment(runtime, targets)
  // 不同 Core 可能返回相同会话标识。切换网关时同步卸载旧编辑器，避免用旧草稿查询或写入新网关。
  const [pickerOwner, setPickerOwner] = useState({ api: runtime.api, generation: 0 })
  if (pickerOwner.api !== runtime.api) {
    setPickerOwner({ api: runtime.api, generation: pickerOwner.generation + 1 })
  }
  const pickerKey = JSON.stringify([pickerOwner.generation, ...targets.map(environmentSessionKey)])
  const current = targets.length === 1 && targets[0] ? environment.contexts.get(environmentSessionKey(targets[0])) : undefined
  // 多目标仍提交完整选择，由 Core 逐项返回结果，不能静默跳过不支持的目标。
  const mode = targets.length === 1 ? sessionCommandMode(targets[0]?.ssh_runtime) : undefined
  const modeHint = mode === 'probing' ? t('commandDispatch.probing')
    : mode === 'unknown' ? t('workbench.systemInfo.runtimeUnknown')
    : mode === 'unsupported' && environment.mode === 'auto' ? t('commandDispatch.unsupported')
    : !targets.length || environment.options ? ''
    : targets.every(target => supportsMode(target, environment.mode)) ? t('commandDispatch.environment.incomplete')
    : t('commandDispatch.environment.unsupported')
  const commandTooLarge = commandDispatchUTF8ByteLength(command) > maximumCommandDispatchBytes
  const tooManyTargets = targetSessionIds.length > maximumCommandDispatchTargets
  const validationMessage = tooManyTargets
    ? t('commandDispatch.tooManyTargets', {
        count: targetSessionIds.length,
        max: maximumCommandDispatchTargets,
      })
    : commandTooLarge
      ? t('commandDispatch.commandTooLarge', { max: maximumCommandDispatchBytes / 1024 })
      : modeHint
  const canSend = command.trim().length > 0
    && !containsCommandLineBreak(command)
    && !commandTooLarge
    && targetSessionIds.length > 0
    && !tooManyTargets
    && !modeHint
    && !state.recovering
    && !state.starting
    && !switching
  const changeScope = useCallback((nextScope: CommandDispatchScope) => {
    setScope(nextScope)
    if (
      nextScope === 'selected'
      && selectedSessionIds.size === 0
      && activeSession?.kind === 'ssh'
      && activeSession.status === 'connected'
    ) {
      setSelectedSessionIds(new Set([activeSession.id]))
    }
  }, [activeSession, selectedSessionIds.size])

  const submit = useCallback(async () => {
    if (!canSend || !environment.options) return
    try {
      const nextTask = await runtime.start({
        client_request_id: createClientRequestId(),
        scope,
        command,
        target_session_ids: [...targetSessionIds],
        ...environment.options,
      })
      setActiveResultSessionId(nextTask.targets[0]?.session_id ?? '')
    } catch (error) {
      if (environment.mode === 'configured' && error instanceof TermousApiError
        && ['COMMAND_DISPATCH_TARGET_REJECTED', 'COMMAND_DISPATCH_NOT_FOUND'].includes(error.code)) {
        environment.recheck()
        void message.error(t('commandDispatch.environment.changed'))
        return
      }
      void message.error(error instanceof TermousApiError && error.code === 'COMMAND_DISPATCH_RESULT_UNKNOWN'
        ? t('commandDispatch.resultUnknown')
        : error instanceof Error ? error.message : t('commandDispatch.startFailed'))
    }
  }, [canSend, command, environment, message, runtime, scope, t, targetSessionIds])

  const interruptAll = useCallback(() => {
    void runtime.interruptTask().catch((error) => {
      void message.error(error instanceof Error ? error.message : t('commandDispatch.interruptFailed'))
    })
  }, [message, runtime, t])

  const interruptOne = useCallback((sessionId: string) => {
    void runtime.interruptTarget(sessionId).catch((error) => {
      void message.error(error instanceof Error ? error.message : t('commandDispatch.interruptFailed'))
    })
  }, [message, runtime, t])

  return (
    <section className={styles.root} aria-label={t('commandDispatch.title')} data-command-dispatch-dock="">
      <header className={styles.header}>
        <span className={styles.title}>
          <SquareTerminal size={16} aria-hidden="true" />
          <strong>{t('commandDispatch.title')}</strong>
        </span>
        <div className={styles.segmented} role="group" aria-label={t('commandDispatch.scope')}>
          {(['current', 'selected', 'all'] as const).map((value) => {
            const Icon = scopeIcons[value]
            const label = t(`commandDispatch.scopeValue.${value}`)
            return (
              <button
                key={value}
                type="button"
                aria-label={label}
                title={label}
                className={scope === value ? styles.active : ''}
                aria-pressed={scope === value}
                data-command-dispatch-scope={value}
                onClick={() => changeScope(value)}
              >
                <Icon size={14} aria-hidden="true" /><span>{label}</span>
              </button>
            )
          })}
        </div>
        {scope === 'selected' ? (
          <CommandDispatchTargetPicker
            options={targetOptions}
            selectedSessionIds={selectedSessionIds}
            onChange={(sessionIds) => setSelectedSessionIds(new Set(sessionIds))}
          />
        ) : (
          <span className={styles.destination} title={targets.map(resolveSessionTitle).join('\n')}>
            {!targets.length ? t('commandDispatch.noTargets')
              : scope === 'current' && targets[0] ? resolveSessionTitle(targets[0]) : t('commandDispatch.targetCount', { count: targets.length })}
          </span>
        )}
        <div className={styles['header-actions']}>
          {runtime.tasks.length > 0 ? (
            <CommandDispatchHistory tasks={runtime.tasks} selectedTaskId={task?.id} onSelect={runtime.selectTask} />
          ) : null}
        </div>
      </header>
      <div className={styles.workspace}>
        <CommandDispatchComposer
          value={command}
          onChange={setCommand}
          onSubmit={() => void submit()}
          inputRef={inputRef}
          canSend={canSend}
          busy={state.starting}
          invalid={commandTooLarge}
          validationMessage={validationMessage || (task && state.errorCode === 'COMMAND_DISPATCH_RESULT_UNKNOWN' ? t('commandDispatch.resultUnknown') : '')}
          targetCount={targetSessionIds.length}
          environmentPicker={<CommandEnvironmentPicker key={pickerKey} environment={environment}
            directory={directory} targets={targets} resolveTitle={resolveSessionTitle} onBusyChange={setSwitching}
            disabled={state.starting || tooManyTargets} />}
          context={current}
        />
        <CommandDispatchResults
          state={state}
          sessions={sessions}
          activeResultSessionId={activeResultSessionId}
          terminalSettings={terminalSettings}
          theme={theme}
          resolveSessionTitle={resolveSessionTitle}
          onSelectResult={setActiveResultSessionId}
          onInterruptTarget={interruptOne}
          onInterruptTask={interruptAll}
          onReuseCommand={(value) => {
            setCommand(value)
            inputRef.current?.focus()
          }}
          onJumpToSession={onJumpToSession}
        />
      </div>
    </section>
  )
}

function equalSet(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  return left.size === right.size && [...left].every((value) => right.has(value))
}

function createClientRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `command-dispatch-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
