import { Popover, Tooltip } from 'antd'
import { Layers, Monitor, Scan, Server, SquareTerminal, Timer } from 'lucide-react'
import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Session } from '#entities/session'
import { isCommandDispatchTaskTerminal, useCommandDispatchRuntime } from '#features/command-dispatch'
import { useElementWidth } from '#shared/hooks'
import { DisclosureIcon, type StatusBadgeStatus } from '#shared/ui'
import { formatSessionDuration } from '../model/workbenchFormatters'
import type { WorkbenchTerminalConnection } from '../model/workbenchTerminalTypes'
import styles from './WorkbenchTerminalStatusBar.module.scss'

interface SessionInfoProps {
  session: Session
  status: StatusBadgeStatus
  stateLabel: string
  position: string
  connection?: WorkbenchTerminalConnection
  size?: { cols: number; rows: number }
}

interface CommandToggleProps {
  commandDockOpen: boolean
  onToggleCommandDock: () => void
}

interface StatusBarProps extends Omit<SessionInfoProps, 'session'>, CommandToggleProps {
  session: Session | null
}

export function WorkbenchTerminalStatusBar({ session, commandDockOpen, onToggleCommandDock, ...info }: StatusBarProps) {
  const { t } = useTranslation()
  const bar = useRef<HTMLElement>(null)
  const width = useElementWidth(bar)
  return (
    <footer ref={bar} className={styles.bar} data-tour="workbench-status">
      {session ? (
        <SessionInfo key={session.id} session={session} width={width} {...info} />
      ) : (
        <span className={styles.empty}>
          <span className={styles.dot} aria-hidden="true" />
          {t('workbench.noSession')}
        </span>
      )}
      <CommandToggle commandDockOpen={commandDockOpen} onToggleCommandDock={onToggleCommandDock} />
    </footer>
  )
}

function SessionInfo({ session, status, stateLabel, position, connection, size, width }: SessionInfoProps & { width: number }) {
  const { t } = useTranslation()
  const detailsId = useId()
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (session.status !== 'connected') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [session.status])

  const target = session.kind === 'local'
    ? t('workbench.localTerminal')
    : connection?.endpoint ?? t('workbench.connectionOverview.profileUnavailable')
  const cols = size?.cols ?? session.pty_cols
  const rows = size?.rows ?? session.pty_rows
  const dimensions = cols > 0 && rows > 0 ? `${cols} × ${rows}` : undefined
  const duration = formatSessionDuration(session, now)
  // 同一项指标只出现一次，窄栏收起的部分移入详情。
  const availableWidth = width || Infinity
  const showTarget = availableWidth > 300
  const metrics = [
    { label: t('workbench.sessionCount'), value: position, icon: Layers, minWidth: 680 },
    { label: t('workbench.duration'), value: duration, icon: Timer, minWidth: 420 },
    { label: t('workbench.terminalSize'), value: dimensions, icon: Scan, minWidth: 500 },
  ].filter(metric => metric.value)
  const visible = metrics.filter(metric => availableWidth > metric.minWidth)
  const overflow = metrics.filter(metric => availableWidth <= metric.minWidth)
  const detailsTitle = t('workbench.connectionDetails')
  return (
    <>
      <Popover
        trigger="click"
        placement="topLeft"
        arrow={false}
        destroyOnHidden
        open={open}
        onOpenChange={setOpen}
        classNames={{ container: styles.surface }}
        content={(
          <ConnectionDetails id={detailsId} session={session} connection={connection}
            target={showTarget ? undefined : target} overflow={overflow} />
        )}
      >
        <button
          type="button"
          className={styles.summary}
          aria-label={`${detailsTitle} · ${stateLabel} · ${target}`}
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'Tab') setOpen(false)
          }}
        >
          <span className={styles.dot} data-status={status} aria-hidden="true" />
          <span className={styles.state} title={open ? undefined : stateLabel}>{stateLabel}</span>
          {showTarget && <span className={styles.target} title={open ? undefined : target}>{target}</span>}
          <DisclosureIcon direction="up" expanded={open} />
        </button>
      </Popover>
      {visible.length > 0 && (
        <div className={styles.metrics}>
          {visible.map(({ label, icon: Icon, value }) => (
            <Tooltip key={label} title={label}>
              <span><Icon size={14} role="img" aria-label={label} />{value}</span>
            </Tooltip>
          ))}
        </div>
      )}
    </>
  )
}

interface ConnectionDetailsProps {
  id: string
  session: Session
  connection?: WorkbenchTerminalConnection
  target?: string
  overflow: { label: string; value?: string }[]
}

function ConnectionDetails({ id, session, connection, target, overflow }: ConnectionDetailsProps) {
  const { t } = useTranslation()
  const ssh = session.kind === 'ssh' ? connection : undefined
  const Icon = session.kind === 'ssh' ? Server : Monitor
  const title = t('workbench.connectionDetails')
  const platform = session.kind === 'ssh' ? session.ssh_runtime?.platform : undefined
  const started = Date.parse(session.started_at)
  const ended = session.ended_at ? Date.parse(session.ended_at) : NaN
  return (
    <section id={id} aria-label={title} className={styles.details}>
      <div className={styles.heading}>
        <Icon size={17} aria-hidden="true" />
        <div>
          <strong>{ssh?.hostName || title}</strong>
          <span>{t(`sessionOrigin.${session.origin}`)}</span>
        </div>
        {platform && <span className={styles.platform}>{t(`hosts.platform.${platform}`, { defaultValue: platform })}</span>}
      </div>
      <dl>
        {target && <><dt>{t('workbench.target')}</dt><dd>{target}</dd></>}
        {ssh?.profileName && <><dt>{t('workbench.sshProfile')}</dt><dd>{ssh.profileName}</dd></>}
        {Number.isFinite(started) && <><dt>{t('workbench.startedAt')}</dt><dd>{new Date(started).toLocaleString()}</dd></>}
        {Number.isFinite(ended) && <><dt>{t('workbench.endedAt')}</dt><dd>{new Date(ended).toLocaleString()}</dd></>}
        {overflow.map(({ label, value }) => (
          <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>
        ))}
        <dt>{t('workbench.sessionId')}</dt><dd className={styles.identifier}>{session.id}</dd>
      </dl>
    </section>
  )
}

function CommandToggle({ commandDockOpen, onToggleCommandDock }: CommandToggleProps) {
  const { t } = useTranslation()
  const { tasks } = useCommandDispatchRuntime()
  // 查看历史结果时，仍提示其他正在运行的任务。
  const active = tasks.filter((task) => !isCommandDispatchTaskTerminal(task.status))
  const title = t('commandDispatch.title')
  const action = commandDockOpen ? t('commandDispatch.collapseDock') : t('commandDispatch.expandDock')
  const activity = active.length === 1
    ? `${t(`commandDispatch.status.${active[0].status}`)} · ${t('commandDispatch.targetCount', { count: active[0].total_targets })}`
    : active.length > 1 ? t('commandDispatch.activeTasks', { count: active.length }) : undefined
  return (
    <Tooltip title={activity ? `${action} · ${activity}` : action} placement="topRight" trigger={['hover', 'focus']}>
      <button
        type="button"
        className={styles.command}
        aria-expanded={commandDockOpen}
        aria-controls="command-dispatch-drawer"
        aria-label={title}
        aria-description={activity}
        data-tour="command-console"
        data-command-dispatch-toggle=""
        onClick={onToggleCommandDock}
      >
        <SquareTerminal size={15} aria-hidden="true" />
        <span className={styles.label}>{title}</span>
        {active.length > 0 && <strong className={styles.activity}>{active.length}</strong>}
        <DisclosureIcon expanded={commandDockOpen} direction="up" />
      </button>
    </Tooltip>
  )
}
