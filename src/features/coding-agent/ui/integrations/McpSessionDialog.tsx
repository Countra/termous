import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Alert, Button, Modal, Select, Tag } from 'antd'
import { Cable, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentIntegration, CodexMcpClient, CodexMcpCommand, CodexMcpEntry, CodexMcpSelection } from '#common/coding-agent'
import type { SkillSessionTarget } from '#common/contracts'
import { useCodexMcpConfiguration, type CodexMcpGateway } from '#entities/coding-agent'
import { defaultMcpScopes, mcpScopes, type McpClientToken, type McpScope } from '#entities/mcp-access'
import { modalSurfaceStyles } from '#shared/ui'
import { McpSessionAuthorizationForm, type AuthorizationDraft, type McpSessionAuthorization } from './McpSessionAuthorization'
import styles from './McpSessionDialog.module.scss'

type Intent = { name: string } & ({ kind: 'install' } | { kind: 'remove' } | { kind: 'permissions'; client: CodexMcpClient })
interface Props {
  gateway: Pick<CodexMcpGateway, 'mcpConfiguration' | 'mcpAction'>
  authorization: McpSessionAuthorization
  target: SkillSessionTarget
  status?: CodingAgentIntegration
  stateLabel: string
  checking: boolean
  onCheck?: (status?: CodingAgentIntegration) => void
  onOpenMCP: () => void
  onClose: () => void
}

function makeAuthorizationDraft(entry?: CodexMcpEntry, client?: CodexMcpClient): AuthorizationDraft {
  return {
    mode: entry?.reusable_credential ? 'reuse' : 'create',
    name: 'Codex',
    token: '',
    scopes: client ? mcpScopes.filter(scope => client.scopes.includes(scope)) : [...defaultMcpScopes],
    approvalBypass: client?.approval_bypass ?? false,
  }
}

export function McpSessionDialog({ gateway, authorization, target, status, stateLabel, checking, onCheck, onOpenMCP, onClose }: Props) {
  const { t } = useTranslation()
  const selection = useMemo<CodexMcpSelection>(() => ({
    engine_id: target.engine_id, session_id: target.session_id, source_id: target.source_id, generation: target.generation,
  }), [target.engine_id, target.session_id, target.source_id, target.generation])
  const config = useCodexMcpConfiguration(gateway, selection)
  const preview = config.configuration
  const fieldId = useId()
  const [selected, setSelected] = useState('')
  const [intent, setIntent] = useState<Intent>()
  const [draft, setDraft] = useState(makeAuthorizationDraft)
  const [issued, setIssued] = useState<{ name: string; credential: McpClientToken }>()
  const [authorizing, setAuthorizing] = useState(false)
  const [authorizationError, setAuthorizationError] = useState(false)
  const submitting = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const name = preview?.entries.find(entry => entry.name === selected)?.name
    ?? preview?.entries.find(entry => entry.name === status?.server_name)?.name
    ?? preview?.entries[0]?.name ?? preview?.default_name
  const entry = preview?.entries.find(entry => entry.name === name)
  const activeEntry = preview?.entries.find(entry => entry.name === intent?.name)
  const editClient = intent?.kind === 'permissions' ? intent.client : undefined
  const credential = issued && issued.name === intent?.name ? issued.credential : undefined
  const busy = config.saving || authorizing
  const blocked = busy || config.reading || Boolean(config.readError)
  const conflict = Boolean(intent && (
    (intent.kind === 'install' ? !activeEntry?.writable && (Boolean(activeEntry) || preview?.default_name !== intent.name)
      : intent.kind === 'remove' ? !activeEntry?.writable
        : activeEntry?.client?.id !== intent.client.id || activeEntry?.client?.revision !== intent.client.revision)
  ))
  const canInstall = !!intent && intent.kind === 'install' && !conflict && (
    Boolean(credential) || (draft.mode === 'reuse' ? activeEntry?.reusable_credential
      : draft.mode === 'paste' ? Boolean(draft.token.trim())
        : authorization.validName(draft.name) && draft.scopes.length > 0)
  )

  function start(next: Intent) {
    setAuthorizationError(false)
    setSelected(next.name)
    setIntent(next)
    setDraft(makeAuthorizationDraft(entry, next.kind === 'permissions' ? next.client : undefined))
  }

  function submit(fields: CodexMcpCommand) {
    if (!preview || blocked) return
    return config.submit({ ...selection, target_id: preview.target_id, expected_config_version: preview.version, ...fields })
  }

  async function confirm() {
    if (!intent || blocked || conflict || submitting.current) return
    submitting.current = true
    setAuthorizationError(false)
    try {
      if (intent.kind === 'remove') {
        const receipt = await submit({ action: 'remove', name: intent.name })
        if (receipt && receipt.state !== 'uncertain') setIntent(undefined)
        return
      }
      if (intent.kind === 'permissions') {
        const unknown = intent.client.scopes.filter(scope => !mcpScopes.includes(scope as McpScope))
        const receipt = await submit({
          action: 'update_permissions', name: intent.name, client_id: intent.client.id, expected_client_revision: intent.client.revision,
          scopes: [...draft.scopes, ...unknown], approval_bypass: draft.approvalBypass,
        })
        if (receipt && receipt.state !== 'uncertain') {
          setIntent(undefined)
          await authorization.reloadClients().catch(() => { if (mounted.current) setAuthorizationError(true) })
        }
        return
      }
      let current = credential
      if (!current && draft.mode === 'create') {
        setAuthorizing(true)
        try {
          current = await authorization.createClient({ name: draft.name.trim(), scopes: draft.scopes, approval_bypass: draft.approvalBypass })
          if (!mounted.current) return
          setIssued({ name: intent.name, credential: current })
        } catch {
          if (mounted.current) setAuthorizationError(true)
          return
        } finally {
          if (mounted.current) setAuthorizing(false)
        }
      }
      const reused = draft.mode === 'reuse' ? activeEntry?.client : undefined
      const receipt = await submit({
        action: 'apply_configuration', name: intent.name, token: current?.token ?? (draft.mode === 'paste' ? draft.token.trim() : undefined),
        client_id: current?.client.id ?? reused?.id, expected_client_revision: current?.client.revision ?? reused?.revision,
      })
      if (receipt && receipt.state !== 'uncertain') {
        setIssued(undefined)
        setDraft(makeAuthorizationDraft())
        setIntent(undefined)
        setSelected(intent.name)
      }
    } finally {
      submitting.current = false
    }
  }

  let statusText = stateLabel
  if (entry && !entry.enabled) {
    statusText = t('codingAgent.integrations.mcpManagement.paused')
  } else if (entry && status?.server_name !== entry.name) {
    if (entry.session) statusText = t(`codingAgent.integrations.mcp.${entry.session.state}`)
    else if (status?.server_name) statusText = t('codingAgent.integrations.mcpManagement.unchecked')
  }
  const canSubmit = !blocked && !conflict && (intent?.kind === 'install' ? canInstall : intent?.kind === 'permissions' ? draft.scopes.length > 0 : true)
  const confirmLabel = t(intent?.kind === 'remove' ? 'codingAgent.integrations.mcpManagement.remove'
    : intent?.kind === 'permissions' ? 'app.save' : credential ? 'app.retry'
      : activeEntry ? 'codingAgent.integrations.mcpManagement.reinstall' : 'codingAgent.integrations.mcpManagement.install')
  const check = async () => {
    const current = await config.reload(entry?.name)
    if (!current) return
    const verified = current.entries.find(item => item.name === entry?.name)?.session
    if (verified) onCheck?.({ ...verified, server_name: entry?.name })
    else if (!entry || !status?.server_name || status.server_name === entry.name) onCheck?.()
  }

  return <Modal open centered width={intent?.kind === 'permissions' || intent?.kind === 'install' ? 680 : 540}
    rootClassName={modalSurfaceStyles.root} className={styles.modal}
    title={<span className={styles.title}><Cable size={17} strokeWidth={1.7} aria-hidden="true" />{t('codingAgent.integrations.mcpTitle')}</span>}
    onCancel={() => { if (!busy) onClose() }} closable={!busy} keyboard={!busy} mask={{ closable: false }}
    footer={intent ? <>
      <Button disabled={busy} onClick={() => setIntent(undefined)}>{t('app.back')}</Button>
      <Button type="primary" danger={intent.kind === 'remove'} loading={busy} disabled={!canSubmit} aria-label={confirmLabel}
        onClick={() => void confirm()}>
        {confirmLabel}
      </Button>
    </> : <>
      <Button disabled={busy} onClick={onOpenMCP}>{t('codingAgent.integrations.mcpOpenSettings')}</Button>
      <Button type="primary" disabled={busy} onClick={onClose}>{t('app.close')}</Button>
    </>}>
    <div className={styles.body} aria-busy={config.reading || busy}>
      {!intent && <div className={styles.status}>
        <div className={styles['status-label']}>
          <span>{t('codingAgent.integrations.mcpManagement.sessionStatus')}</span>
          <strong aria-live="polite">{statusText}</strong>
        </div>
        <Button icon={<RefreshCw size={15} />} disabled={busy || config.reading} loading={checking || config.reading}
          onClick={() => void check()}>{t('codingAgent.integrations.mcpManagement.check')}</Button>
      </div>}
      {config.readError && <Alert showIcon type="error" title={t(config.readError === 'CODING_AGENT_MCP_UNSUPPORTED'
        ? 'settings.mcp.codexManagement.unsupported' : 'settings.mcp.codexManagement.previewFailed')} />}
      {config.actionError && <Alert showIcon type="error" title={t(config.actionError === 'CODING_AGENT_CONFLICT'
        ? 'settings.mcp.codexManagement.conflict' : config.actionError === 'CODING_AGENT_MCP_CREDENTIAL'
          ? 'codingAgent.integrations.mcpManagement.invalidCredential' : 'settings.mcp.operationFailed')} />}
      {config.result && !intent && <Alert showIcon type={config.result.state === 'uncertain' ? 'warning' : 'info'}
        title={t(config.result.state === 'reconnect_required' && config.result.session === undefined
          ? 'codingAgent.integrations.mcpManagement.reconnectHint' : `settings.mcp.codexManagement.result.${config.result.state}`)} />}
      {config.result?.state === 'uncertain' && intent && <Alert showIcon type="warning" title={t('settings.mcp.codexManagement.result.uncertain')} />}
      {authorizationError && <Alert showIcon type="error" title={t('settings.mcp.operationFailed')} />}
      {conflict && intent && <Alert showIcon type="warning" title={t('settings.mcp.codexManagement.conflict')} />}

      {preview && !intent && <>
        <dl className={styles.details}>
          <dt id={fieldId}>{t('settings.mcp.codexManagement.registration')}</dt>
          <dd>{preview.entries.length > 1 ? <Select aria-labelledby={fieldId} className={styles.select}
            value={name} options={preview.entries.map(item => ({ value: item.name, label: item.name }))}
            disabled={blocked} onChange={setSelected} /> : <code>{name}</code>}</dd>
          <dt>{t('codingAgent.integrations.mcpManagement.source')}</dt>
          <dd>{t(`codingAgent.integrations.mcpManagement.layer.${entry?.source ?? 'user'}`)}
            <code title={entry?.source_path ?? preview.path}>{entry?.source_path ?? (entry?.source && entry.source !== 'user' ? '' : preview.path)}</code></dd>
          <dt>{t('settings.mcp.codexManagement.client')}</dt>
          <dd>{entry?.client ? <>
            <strong>{entry.client.name}</strong>
            <span className={styles.summary}>
              {t('settings.mcp.codexManagement.scopeCount', { count: entry.client.scopes.length })}
              {entry.client.approval_bypass && <Tag>{t('settings.mcp.approvalBypass')}</Tag>}
              {!entry.client.enabled && <Tag>{t('settings.mcp.clientState.disabled')}</Tag>}
            </span>
          </> : t('codingAgent.integrations.mcpManagement.unbound')}</dd>
        </dl>
        {entry && !entry.writable && <Alert showIcon type="info" title={t('codingAgent.integrations.mcpManagement.readOnly')} />}
        {name && <div className={styles.actions}>
          {(!entry || entry.writable) && <Button type="primary" disabled={blocked} onClick={() => start({ kind: 'install', name })}>
            {t(entry ? 'codingAgent.integrations.mcpManagement.reinstall' : 'codingAgent.integrations.mcpManagement.install')}
          </Button>}
          {entry?.client?.editable && <Button disabled={blocked}
            onClick={() => entry.client && start({ kind: 'permissions', name, client: entry.client })}>{t('codingAgent.integrations.mcpManagement.editPermissions')}</Button>}
          {entry?.writable && <>
            <Button disabled={blocked} onClick={() => void submit({ action: 'set_enabled', name, enabled: !entry.enabled })}>
              {t(entry.enabled ? 'codingAgent.integrations.mcpManagement.pause' : 'codingAgent.integrations.mcpManagement.enable')}
            </Button>
            <Button danger type="text" disabled={blocked} onClick={() => start({ kind: 'remove', name })}>{t('codingAgent.integrations.mcpManagement.remove')}</Button>
          </>}
        </div>}
      </>}
      {intent?.kind === 'remove' && <Alert showIcon type="warning"
        title={t('codingAgent.integrations.mcpManagement.removeConfirm', { name: intent.name })} />}
      {intent && intent.kind !== 'remove' && <>
        {intent.kind === 'install' && <p className={styles.destination}>
          {t('settings.mcp.codexManagement.registration')} <code>{intent.name}</code>
        </p>}
        <McpSessionAuthorizationForm authorization={authorization} entry={activeEntry} value={draft} editing={editClient}
          issued={intent.kind === 'install' ? credential : undefined} disabled={blocked || conflict} onChange={setDraft}
          onReplaceCredential={() => {
            setIssued(undefined)
            setDraft(current => ({ ...current, mode: 'paste', token: '' }))
          }} />
      </>}
    </div>
  </Modal>
}
