import { useId, useState, type ComponentType } from 'react'
import { Alert, Button, Input, Radio } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodexMcpClient, CodexMcpEntry } from '#common/coding-agent'
import type { McpClientInput, McpClientToken, McpScope } from '#entities/mcp-access'
import styles from './McpSessionDialog.module.scss'

export interface McpSessionAuthorization {
  createClient(input: McpClientInput): Promise<McpClientToken>
  reloadClients(): Promise<void>
  validName(name: string): boolean
  ScopeSelector: ComponentType<{
    scopes: McpScope[]
    approvalBypass: boolean
    disabled: boolean
    onScopesChange: (value: McpScope[]) => void
    onApprovalBypassChange: (value: boolean) => void
  }>
}

export type CredentialMode = 'reuse' | 'create' | 'paste'
export interface AuthorizationDraft {
  mode: CredentialMode
  name: string
  scopes: McpScope[]
  approvalBypass: boolean
  token: string
}

export function McpSessionAuthorizationForm({ authorization, entry, value, editing, issued, disabled, onChange, onReplaceCredential }: {
  authorization: McpSessionAuthorization
  entry?: CodexMcpEntry
  value: AuthorizationDraft
  editing?: CodexMcpClient
  issued?: McpClientToken
  disabled: boolean
  onChange: (value: AuthorizationDraft) => void
  onReplaceCredential: () => void
}) {
  const { t } = useTranslation()
  const nameId = useId()
  const tokenId = useId()
  const { ScopeSelector } = authorization
  const [reveal, setReveal] = useState(false)
  if (issued) return <Alert showIcon type="info"
    title={t('codingAgent.integrations.mcpManagement.credentialReady', { name: issued.client.name })}
    action={<Button size="small" disabled={disabled} onClick={onReplaceCredential}>
      {t('codingAgent.integrations.mcpManagement.replaceCredential')}
    </Button>} />

  return <div className={styles.form}>
    {editing ? <Alert showIcon type="warning"
      title={t('codingAgent.integrations.mcpManagement.sharedPermissions', { name: editing.name })} />
      : <Radio.Group
        aria-label={t('codingAgent.integrations.mcpManagement.authorization')}
        className={styles['credential-options']}
        value={value.mode}
        disabled={disabled}
        options={[
          ...(entry?.reusable_credential ? [{ value: 'reuse', label: t('codingAgent.integrations.mcpManagement.reuseCredential', { name: entry.client?.name }) }] : []),
          { value: 'create', label: t('codingAgent.integrations.mcpManagement.createCredential') },
          { value: 'paste', label: t('codingAgent.integrations.mcpManagement.pasteCredential') },
        ]}
        onChange={event => {
          setReveal(false)
          onChange({ ...value, mode: event.target.value, token: '' })
        }}
      />}
    {!editing && value.mode === 'paste' && <div className={styles.field}>
      <label htmlFor={tokenId}>{t('settings.mcp.tokenValue')}</label>
      <Input.Password id={tokenId} autoComplete="off" spellCheck={false} disabled={disabled} value={value.token}
        visibilityToggle={{ visible: reveal, onVisibleChange: setReveal }}
        onChange={event => onChange({ ...value, token: event.target.value })} />
    </div>}
    {!editing && value.mode === 'create' && <div className={styles.field}>
      <label htmlFor={nameId}>{t('settings.mcp.clientName')}</label>
      <Input id={nameId} autoComplete="off" disabled={disabled} value={value.name}
        status={authorization.validName(value.name) ? undefined : 'error'}
        onChange={event => onChange({ ...value, name: event.target.value })} />
    </div>}
    {(editing || value.mode === 'create') && <ScopeSelector scopes={value.scopes} approvalBypass={value.approvalBypass}
      disabled={disabled} onScopesChange={scopes => onChange({ ...value, scopes })}
      onApprovalBypassChange={approvalBypass => onChange({ ...value, approvalBypass })} />}
  </div>
}
