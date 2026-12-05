import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button, Tabs, Tooltip } from 'antd'
import { Cable, Layers3, X, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SkillInstallBridge, SkillSessionTarget } from '#common/contracts'
import type { CodingAgentGateway, CodexMcpGateway } from '#entities/coding-agent'
import { SkillChangeReview, SkillOperationFeedback } from '#shared/skill-installation'
import { FeedbackMessage, FeedbackMessageScope } from '#shared/ui'
import { useCodingAgentMcpStatus, type McpIntegrationConfiguration } from '../../model/useCodingAgentMcpStatus'
import { useCodingAgentSkillsStatus } from '../../model/useCodingAgentSkillsStatus'
import { CodingAgentPopover } from '../primitives/CodingAgentPopover'
import { CodingAgentToolbarTooltip } from '../primitives/CodingAgentToolbarTooltip'
import styles from './CodingAgentIntegrations.module.scss'
import type { McpSessionAuthorization } from './McpSessionAuthorization'
import { McpSessionDialog } from './McpSessionDialog'
import { McpSessionStatus } from './McpSessionStatus'
import { SkillsSessionStatus } from './SkillsSessionStatus'

interface IntegrationProps {
  gateway: Pick<CodingAgentGateway, 'integration' | 'mcpConfiguration' | 'mcpAction' | 'subscribeMcpChanges'>
  bridge?: SkillInstallBridge
  target: SkillSessionTarget
  loaded: boolean
  active: boolean
  configuration?: McpIntegrationConfiguration | null
  authorization?: McpSessionAuthorization
  onOpenMCP: () => void
}

type IntegrationKind = 'mcp' | 'skills'

interface IntegrationTab {
  key: IntegrationKind
  label: string
  status: string
  tone: 'positive' | 'attention' | 'muted'
  icon: LucideIcon
  content: ReactNode
}

export function CodingAgentIntegrations({ gateway, bridge, target, loaded, active, configuration, authorization, onOpenMCP }: IntegrationProps) {
  const { t } = useTranslation()
  const [view, setView] = useState<'details' | 'mcp'>()
  const [selection, setSelection] = useState<IntegrationKind>()
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const mcp = useCodingAgentMcpStatus(gateway, target, loaded, active, configuration)
  const skills = useCodingAgentSkillsStatus(gateway, bridge, target, active)
  const state = configuration?.enabled === false ? 'disabled' : !loaded ? 'unloaded'
    : mcp.status?.state ?? (mcp.failed ? 'checkFailed' : 'checking')
  const current = t(`codingAgent.integrations.mcp.${state}`)
  const stateLabel = mcp.failed && mcp.status && mcp.canCheck ? t('codingAgent.integrations.mcpCached', { state: current }) : current
  const mcpTone = mcp.failed ? 'attention' : state === 'available' ? 'positive'
    : state === 'checking' || state === 'unloaded' || state === 'connecting' || state === 'disabled' ? 'muted' : 'attention'
  const skillsTone = skills.state === 'installed' ? 'positive'
    : skills.state === 'update' || skills.state === 'attention' || skills.state === 'unavailable' ? 'attention' : 'muted'
  const canManageMcp = authorization && gateway.mcpConfiguration && gateway.mcpAction && target.engine_id === 'codex'
  const uninstallPending = Boolean(skills.row?.removal_pending)
  const skillsLabel = t(uninstallPending ? 'settings.mcp.skills.manage.summaryUninstall' : `codingAgent.integrations.skills.${skills.state}`)
  const title = t('codingAgent.integrations.entryTitle')

  useEffect(() => {
    if (!active) setView(undefined)
  }, [active])

  const tabs: IntegrationTab[] = []
  if (gateway.integration) {
    tabs.push({
      key: 'mcp', label: t('codingAgent.integrations.mcpSection'), status: stateLabel, tone: mcpTone, icon: Cable,
      content: <McpSessionStatus check={mcp} stateLabel={stateLabel} tone={mcpTone}
        onManage={canManageMcp ? () => setView('mcp') : undefined} onOpenMCP={openSettings} />,
    })
  }
  if (bridge?.management) {
    tabs.push({
      key: 'skills', label: t('codingAgent.integrations.skillsTitle'), status: skillsLabel, tone: skillsTone, icon: Layers3,
      content: <SkillsSessionStatus skills={skills} target={target} stateLabel={skillsLabel} tone={skillsTone} />,
    })
  }
  if (!tabs.length) return null

  const needsAttention = tabs.find(tab => tab.tone === 'attention')
  const selected = tabs.find(tab => tab.key === selection) ?? needsAttention ?? tabs[0]
  const reviewingSkills = selected.key === 'skills' && Boolean(skills.change.plan?.installation)
  const expanded = active && view === 'details' && !reviewingSkills

  function closeDetails() {
    setView(undefined)
    trigger.current?.focus({ preventScroll: true })
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !expanded) return
    event.preventDefault()
    event.stopPropagation()
    closeDetails()
  }

  function openSettings() {
    setView(undefined)
    onOpenMCP()
  }

  return <>
    <CodingAgentPopover id={`${id}-popover`} open={expanded} onOpenChange={visible => {
      if (!active || view === 'mcp' || (view === 'details' && reviewingSkills)) return
      if (visible) {
        skills.change.closeReview()
        setSelection(selected.key)
      }
      setView(visible ? 'details' : undefined)
    }} trigger="click" placement="bottomRight" destroyOnHidden content={<IntegrationDetails
      id={id} title={title} expanded={expanded} tabs={tabs} selected={selected} onSelect={setSelection}
      onClose={closeDetails} onKeyDown={closeOnEscape} />}>
      <CodingAgentToolbarTooltip id={`${id}-hint`} title={title} disabled={Boolean(view)}>
        <button ref={trigger} type="button" className={styles.trigger} aria-label={title}
          aria-description={needsAttention ? t('codingAgent.integrations.entryAttention') : undefined}
          aria-haspopup="dialog" aria-expanded={expanded} aria-controls={expanded ? id : undefined} onKeyDown={closeOnEscape}>
          <img src="./termous-icon.png" width={18} height={18} alt="" />
          {needsAttention && <span className={styles['attention-mark']} aria-hidden="true" />}
        </button>
      </CodingAgentToolbarTooltip>
    </CodingAgentPopover>
    {active && view === 'mcp' && canManageMcp && <McpSessionDialog
      gateway={gateway as Pick<CodexMcpGateway, 'mcpConfiguration' | 'mcpAction'>}
      authorization={authorization} target={target} status={mcp.status} stateLabel={stateLabel} checking={mcp.checking}
      onCheck={mcp.canCheck ? verified => verified ? mcp.acceptStatus(verified) : mcp.refresh() : undefined}
      onOpenMCP={openSettings} onClose={() => setView('details')} />}
    {active && view === 'details' && reviewingSkills && <SkillChangeReview plan={skills.change.plan}
      onApply={replace => { void skills.change.applyReview(replace) }} onClose={skills.change.closeReview} />}
    <SkillOperationFeedback active={active} feedback={skills.change.feedback} onDismiss={skills.change.dismissFeedback} />
    {expanded && selected.key === 'skills' && !skills.change.feedback && skills.inspectionError && (
      <FeedbackMessageScope scope={id}>
        <FeedbackMessage type={uninstallPending ? 'warning' : 'error'} placement="topRight"
          title={uninstallPending ? skillsLabel : t('settings.mcp.skills.checkFailed')}
          description={t(uninstallPending ? 'settings.mcp.skills.manage.removal.retryInSettings' : `settings.mcp.skills.errors.${skills.inspectionError}`)} />
      </FeedbackMessageScope>
    )}
  </>
}

function IntegrationDetails({ id, title, expanded, tabs, selected, onSelect, onClose, onKeyDown }: {
  id: string
  title: string
  expanded: boolean
  tabs: IntegrationTab[]
  selected: IntegrationTab
  onSelect: (key: IntegrationKind) => void
  onClose: () => void
  onKeyDown: (event: KeyboardEvent) => void
}) {
  const { t } = useTranslation()
  const panel = useRef<HTMLDivElement>(null)
  const SelectedIcon = selected.icon

  useLayoutEffect(() => {
    if (!expanded) return
    let current = true
    // 提交后再移动焦点，避免焦点提示的关闭流程在提交过程中同步更新。
    queueMicrotask(() => {
      if (current) panel.current?.focus({ preventScroll: true })
    })
    return () => { current = false }
  }, [expanded])

  return <div ref={panel} id={id} role="dialog" aria-labelledby={`${id}-title`} tabIndex={-1}
    inert={!expanded} onKeyDown={onKeyDown} className={styles.panel}>
    <header className={styles['panel-header']}>
      <h2 id={`${id}-title`}>{title}</h2>
      <Tooltip title={t('app.close')} trigger={['hover', 'focus']}>
        <Button type="text" size="small" icon={<X size={15} aria-hidden="true" />} aria-label={t('app.close')} onClick={onClose} />
      </Tooltip>
    </header>
    {tabs.length > 1 ? (
      <Tabs id={`${id}-tabs`} className={styles.tabs}
        classNames={{ body: styles['tab-body'], content: styles['tab-content'], indicator: styles['tab-indicator'] }}
        activeKey={selected.key}
        onChange={key => onSelect(key as IntegrationKind)} tabBarGutter={0}
        animated={{ inkBar: true, tabPane: false }} indicator={{ size: 72, align: 'center' }}
        items={tabs.map(({ key, label, icon: Icon, status, tone, content }) => ({
          key,
          label: <span className={styles['tab-label']} title={status}>
            <Icon size={15} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span>
            <span className={styles['tab-status']} data-tone={tone} aria-hidden="true" />
          </span>,
          children: content,
        }))} />
    ) : (
      <section className={styles.standalone} aria-labelledby={`${id}-kind`}>
        <h3 id={`${id}-kind`}><SelectedIcon size={15} strokeWidth={1.7} aria-hidden="true" />{selected.label}</h3>
        {selected.content}
      </section>
    )}
  </div>
}
