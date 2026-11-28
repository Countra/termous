import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, Tooltip } from 'antd'
import { ArrowDownToLine, Braces, PlugZap, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentIntegration, CodingAgentCatalogEntry } from '#common/coding-agent'
import type { SkillInstallation, SkillInstallBridge, SkillInstallError, SkillSessionTarget } from '#common/contracts'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { SkillChangeFeedback, SkillChangeReview, useSkillChanges } from '#shared/skill-installation'
import { CodingAgentPopover } from '../primitives/CodingAgentPopover'
import styles from './CodingAgentIntegrations.module.scss'

type IntegrationInspector = NonNullable<CodingAgentGateway['integration']>

interface IntegrationProps {
  inspect?: IntegrationInspector
  bridge?: SkillInstallBridge
  target: SkillSessionTarget
  loaded: boolean
  active: boolean
  onOpenMCP: () => void
}

export function CodingAgentIntegrations(props: IntegrationProps) {
  return <div className={styles.controls}>
    {props.inspect && <MCPStatus {...props} inspect={props.inspect} />}
    {props.bridge?.management && <SkillsStatus {...props} bridge={props.bridge} />}
  </div>
}

function MCPStatus({ inspect, target, loaded, active, onOpenMCP }: IntegrationProps & { inspect: IntegrationInspector }) {
  const { t } = useTranslation()
  const [mcp, setMcp] = useState<CodingAgentIntegration>()
  const [refresh, setRefresh] = useState(0)
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!active || !loaded) return
    setMcp(undefined)
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = async (attempt = 0) => {
      const status = await inspect(target, target.session_id, 'mcp', false, controller.signal)
        .catch((): CodingAgentIntegration => ({ state: 'unverified' }))
      if (controller.signal.aborted) return
      setMcp(status)
      if (status.state === 'connecting' && attempt < 3) timer = setTimeout(() => void check(attempt + 1), 600 * 2 ** attempt)
    }
    void check()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [inspect, target, loaded, active, refresh])
  useEffect(() => {
    if (!active || !loaded) return
    const onFocus = () => setRefresh(value => value + 1)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [active, loaded])
  const state = loaded ? mcp?.state ?? 'checking' : 'unloaded'
  const message = t(`codingAgent.integrations.mcp.${state}`)
  const label = t('codingAgent.integrations.mcpLabel', { state: message })
  const available = state === 'available'
  const expanded = active && available && open
  const close = (event: KeyboardEvent) => {
    if (!expanded || event.key !== 'Escape') return
    event.stopPropagation()
    setOpen(false)
    trigger.current?.focus()
  }
  const hint = available ? label : t('codingAgent.integrations.mcpSettingsHint', { state: message })
  return <div onKeyDown={close}>
    <CodingAgentPopover open={expanded} onOpenChange={setOpen} trigger={available ? 'click' : []} placement="bottomRight" content={<div className={styles.popover}>
    <div className={styles.heading}><strong>{t('codingAgent.integrations.mcpTitle')}</strong>
      <Button type="text" size="small" icon={<RefreshCw size={14} />} aria-label={t('codingAgent.refresh')} onClick={() => setRefresh(value => value + 1)} />
    </div>
    <span className={styles.detail}>{message}</span>
    {mcp?.server_name && <code className={styles.path}>{mcp.server_name}</code>}
    </div>}>
      <button ref={trigger} type="button" title={hint} className={styles.status}
        data-tone={available ? 'positive' : state === 'checking' || state === 'unloaded' ? 'muted' : 'attention'}
        aria-label={label} aria-expanded={available ? expanded : undefined} onClick={() => { if (!available) { setOpen(false); onOpenMCP() } }}>
        <PlugZap size={14} aria-hidden="true" /><span>MCP</span><i aria-hidden="true" />
      </button>
    </CodingAgentPopover>
  </div>
}

function SkillsStatus({ bridge, inspect, target, active }: IntegrationProps & { bridge: SkillInstallBridge }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [row, setRow] = useState<SkillInstallation>()
  const [error, setError] = useState<SkillInstallError>()
  const [discovery, setDiscovery] = useState<CodingAgentIntegration>()
  const [refresh, setRefresh] = useState(0)
  const management = bridge.management
  const change = useSkillChanges(bridge, () => setRefresh(value => value + 1))
  useEffect(() => {
    if (!active || !management) return
    let current = true
    void management.inspectSession(target).then(response => {
      if (!current) return
      setRow(response.ok ? response.value : undefined)
      setError(response.ok ? undefined : response.error)
    }, () => {
      if (!current) return
      setRow(undefined)
      setError('io_error')
    })
    return () => { current = false }
  }, [active, management, target, refresh])
  useEffect(() => {
    if (!active || !inspect) return
    const controller = new AbortController()
    void inspect(target, target.session_id, 'skills', refresh > 0, controller.signal).then(value => {
      if (!controller.signal.aborted) setDiscovery(value)
    }, () => { if (!controller.signal.aborted) setDiscovery({ state: 'unverified' }) })
    return () => controller.abort()
  }, [active, inspect, target, refresh])

  const canInstall = row?.items.some(item => item.state === 'missing') ?? false
  const canUpdate = row?.items.some(item => item.state === 'update' || item.state === 'retired') ?? false
  const hasConflicts = row?.items.some(item => item.state === 'modified' || item.state === 'conflict') ?? false
  const needsAttention = hasConflicts || row?.items.some(item => item.state === 'retired_modified' || item.state === 'unavailable')
  const canRemember = row && !row.recorded_at && row.items.some(item => item.state !== 'missing' && item.state !== 'unavailable')
  const persisted = row?.items.filter(item => item.state !== 'missing' && item.state !== 'retired' && item.state !== 'unavailable') ?? []
  const states = persisted.map(item => row && discoveredState(row, item.name, discovery))
  const label = t(`codingAgent.integrations.skills.${error || row?.error ? 'unavailable'
    : !row ? 'checking' : canUpdate ? 'update' : needsAttention ? 'attention' : canInstall ? 'missing'
      : states.length > 0 && states.every(state => state === 'discovered') ? 'ready' : 'installed'}`)
  const actionLabel = t(canUpdate ? 'settings.mcp.skills.manage.update' : 'settings.mcp.skills.install')
  function execute(action: 'apply' | 'review' | 'remember') {
    if (!row) return
    if (action === 'review') setOpen(false)
    else setOpen(true)
    void change.execute(row.id, { session: target }, action)
  }
  return <>
    <div className={styles.group} onKeyDown={event => {
      if (!open || event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }}>
      <CodingAgentPopover open={open && active} onOpenChange={setOpen} trigger="click" placement="bottomRight" content={<div className={styles.popover}>
        <div className={styles.heading}><strong>{t('codingAgent.integrations.skillsTitle')}</strong>
          <Button type="text" size="small" icon={<RefreshCw size={14} />} aria-label={t('codingAgent.refresh')} disabled={Boolean(change.busy)} onClick={() => setRefresh(value => value + 1)} />
        </div>
        <div className={styles.detail}>{label}</div>
        {row && <>
          <code className={styles.path}>{row.target_directory}</code>
          <div className={styles.versions}>
            <span>{t('settings.mcp.skills.manage.installedVersion', { version: row.installed_version ?? t('settings.mcp.skills.manage.unknownVersion') })}</span>
            <span>{t('settings.mcp.skills.manage.availableVersion', { version: row.available_version ?? t('settings.mcp.skills.manage.unknownVersion') })}</span>
          </div>
          {row.items.length > 0 && <ul className={styles.list}>
            {row.items.map(item => <li key={item.name}>
              <code title={item.name}>{item.name}</code>
              <span>{item.state === 'current' ? t(`codingAgent.integrations.discovery.${discoveredState(row, item.name, discovery)}`) : t(`settings.mcp.skills.manage.state.${item.state}`)}</span>
            </li>)}
          </ul>}
          <div className={styles.actions}>
            {(canUpdate || canInstall) && <Button size="small" type="primary" loading={Boolean(change.busy)} onClick={() => execute('apply')}>{actionLabel}</Button>}
            {hasConflicts && <Button size="small" disabled={Boolean(change.busy)} onClick={() => execute('review')}>{t('settings.mcp.skills.manage.review')}</Button>}
            {canRemember && <Button size="small" disabled={Boolean(change.busy)} onClick={() => execute('remember')}>{t('settings.mcp.skills.manage.remember')}</Button>}
          </div>
          {row.recovery_path && <code className={styles.path}>{row.recovery_path}</code>}
        </>}
        <SkillChangeFeedback result={change.result} error={change.error ?? error ?? row?.error} />
      </div>}>
        <button ref={trigger} type="button" className={styles.status} data-tone={canUpdate || needsAttention || error || row?.error ? 'attention' : !canInstall && states.length > 0 && states.every(state => state === 'discovered') ? 'positive' : 'muted'}
          aria-label={label} aria-expanded={open && active} title={label}>
          <Braces size={14} aria-hidden="true" /><span>Skills</span><i aria-hidden="true" />
        </button>
      </CodingAgentPopover>
      {(canInstall || canUpdate) && <Tooltip title={actionLabel} trigger={['hover', 'focus']}>
        <button type="button" className={styles.quick} disabled={Boolean(change.busy)} aria-label={actionLabel} onClick={() => execute('apply')}>
          <ArrowDownToLine size={13} aria-hidden="true" />
        </button>
      </Tooltip>}
    </div>
    <SkillChangeReview plan={change.plan} onApply={replace => { setOpen(true); void change.applyReview(replace) }} onClose={change.closeReview} />
  </>
}

function discoveredState(installation: SkillInstallation, name: string, discovery: CodingAgentIntegration | undefined) {
  if (discovery?.state !== 'available') return 'unknown'
  const target = normalize(`${installation.target_directory}/${name}/SKILL.md`)
  const skills = discovery.skills ?? []
  const installed = skills.find((skill: CodingAgentCatalogEntry) => skill.path && normalize(skill.path) === target)
  if (installed) return installed.enabled ? 'discovered' : 'disabled'
  return skills.some(skill => skill.name === name && skill.enabled) ? 'otherSource' : 'undiscovered'
}

function normalize(input: string) {
  const normal = input.replace(/\\/g, '/').replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\//, '')
  return /^[a-z]:\//i.test(normal) || normal.startsWith('//') ? normal.toLowerCase() : normal
}
