import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { MonitorSmartphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodingAgentToolbarTooltip, CodingAgentWorkspace, CodingWorkbenchInbox, countWorkbenchPending } from '#features/coding-agent'
import { isValidMcpClientName, McpScopeSelector, useMcpConnectionConfiguration, useOptionalMcpAccessRuntime } from '#features/mcp-access'
import type { CloudGateway } from '#entities/cloud'
import type { InboxGateway, InboxSnapshot, InboxTarget, InboxTaskDraft } from '#common/coding-workbench'
import styles from './CodingAgentPage.module.scss'

type Props = Omit<ComponentProps<typeof CodingAgentWorkspace>, 'workbenchAction' | 'mcpAuthorization' | 'mcpConfiguration'> & {
  inbox: InboxGateway
  cloud?: Pick<CloudGateway, 'devices' | 'subscribeChanges'>
  generation?: string
  inboxIntent?: InboxTarget
  onInboxIntentHandled?: (target: InboxTarget) => void
  drafts?: Map<string, InboxTaskDraft>
  snapshot?: InboxSnapshot
  readError?: string
  refresh: () => void
}

export function CodingAgentPage({ inbox, cloud, generation, inboxIntent, onInboxIntentHandled, snapshot, readError, refresh, drafts, ...local }: Props) {
  const { t } = useTranslation()
  const mcpConfiguration = useMcpConnectionConfiguration()
  const mcp = useOptionalMcpAccessRuntime()
  const [view, setView] = useState<{ generation: string; open: boolean } | undefined>(
    () => generation && inboxIntent ? { generation, open: true } : undefined,
  )
  const entry = useRef<HTMLButtonElement>(null)
  const inboxSurface = useRef<HTMLDivElement>(null)
  const previous = useRef(false)
  const visited = !!generation && view?.generation === generation
  const remote = visited && view.open
  const count = useMemo(() => countWorkbenchPending(snapshot), [snapshot])
  const label = count ? t('codingAgent.workbench.openWithPending', { count }) : t('codingAgent.workbench.title')

  useEffect(() => {
    setView(current => current && current.generation === generation ? { ...current, open: false } : undefined)
  }, [generation, local.target])
  useEffect(() => {
    if (generation && inboxIntent) setView({ generation, open: true })
  }, [generation, inboxIntent])
  useEffect(() => {
    if (remote) inboxSurface.current?.focus({ preventScroll: true })
    else if (previous.current) entry.current?.focus({ preventScroll: true })
    previous.current = remote
  }, [remote])

  return <div className={styles.page} data-tour="coding-agent-workspace">
    <div className={styles.surface} data-tour="coding-agent-local" hidden={remote} inert={remote}>
      <CodingAgentWorkspace {...local} mcpConfiguration={mcpConfiguration}
        mcpAuthorization={mcp ? { createClient: mcp.createClient, reloadClients: mcp.reload, validName: isValidMcpClientName, ScopeSelector: McpScopeSelector } : undefined}
        integrationActive={local.integrationActive !== false && !remote} workbenchAction={generation && <CodingAgentToolbarTooltip title={label} disabled={remote}>
        <button ref={entry} type="button" className={styles.entry} data-tour="coding-agent-cross-device" aria-label={label} onClick={() => setView({ generation, open: true })}>
          <MonitorSmartphone size={17} aria-hidden="true" />
          {count > 0 && <span aria-hidden="true">{count > 99 ? '99+' : count}</span>}
        </button>
      </CodingAgentToolbarTooltip>} />
    </div>
    {visited && <div className={styles.surface} data-tour="coding-agent-inbox" ref={inboxSurface} tabIndex={-1} hidden={!remote} inert={!remote}>
      <CodingWorkbenchInbox key={generation} gateway={inbox} cloud={cloud} generation={generation}
        snapshot={snapshot} readError={readError} refresh={refresh} target={inboxIntent} drafts={drafts}
        onTargetHandled={onInboxIntentHandled} onBack={() => {
          if (inboxIntent) onInboxIntentHandled?.(inboxIntent)
          setView({ generation, open: false })
        }} />
    </div>}
  </div>
}
