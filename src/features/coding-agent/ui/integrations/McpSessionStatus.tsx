import { Button } from 'antd'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { useCodingAgentMcpStatus } from '../../model/useCodingAgentMcpStatus'
import styles from './CodingAgentIntegrations.module.scss'

interface Props {
  check: ReturnType<typeof useCodingAgentMcpStatus>
  stateLabel: string
  tone: 'positive' | 'attention' | 'muted'
  onManage?: () => void
  onOpenMCP: () => void
}

export function McpSessionStatus({ check, stateLabel, tone, onManage, onOpenMCP }: Props) {
  const { t } = useTranslation()

  return <>
    <div className={styles['pane-body']}>
      <dl className={styles.fields}>
        <dt>{t('codingAgent.integrations.mcpManagement.sessionStatus')}</dt>
        <dd>
          <span role="status" className={styles.status} data-tone={tone}>{stateLabel}</span>
        </dd>
        {check.status?.server_name && <>
          <dt>{t('settings.mcp.codexManagement.registration')}</dt>
          <dd><code>{check.status.server_name}</code></dd>
        </>}
      </dl>
      {check.failed && check.status && !check.checking && check.canCheck && (
        <p className={styles.detail} role="status">{t('codingAgent.integrations.mcp.checkFailed')}</p>
      )}
    </div>
    <div className={styles['pane-footer']}>
      <Button type="text" size="small" icon={<RefreshCw size={14} aria-hidden="true" />}
        aria-label={t('codingAgent.integrations.mcpRefresh')} aria-busy={check.checking} loading={check.checking}
        disabled={!check.canCheck} onClick={check.refresh}>
        {t('codingAgent.integrations.recheck')}
      </Button>
      <Button size="small" onClick={onManage ?? onOpenMCP}>
        {t(onManage ? 'codingAgent.integrations.mcpManage' : 'codingAgent.integrations.mcpOpenSettings')}
        <ChevronRight size={13} aria-hidden="true" />
      </Button>
    </div>
  </>
}
