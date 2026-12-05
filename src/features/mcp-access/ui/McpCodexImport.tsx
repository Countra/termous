import { useEffect, useId, useMemo, useState } from 'react'
import { Alert, App as AntdApp, Button, Select, Skeleton, Tag } from 'antd'
import { ArrowDownToLine, Check, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodexMcpSelection, CodexMcpTarget } from '#common/coding-agent'
import { CodexMark, useCodexMcpConfiguration, type CodexMcpGateway } from '#entities/coding-agent'
import type { McpClientToken } from '#entities/mcp-access'
import { termousNotificationClassName } from '#shared/ui'
import { McpScopePreview } from './clients/McpScopePreview'
import styles from './McpCodexImport.module.scss'

export function McpCodexImport({ gateway, credential, busy, onBusy }: {
  gateway?: CodexMcpGateway
  credential: McpClientToken
  busy: boolean
  onBusy: (busy: boolean) => void
}) {
  const { t } = useTranslation()
  const label = useId()
  const [targets, setTargets] = useState<CodexMcpTarget[]>()
  const [selected, setSelected] = useState('')
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!gateway) return
    const controller = new AbortController()
    setError(false)
    setTargets(undefined)
    void gateway.mcpTargets(controller.signal).then(items => {
      if (controller.signal.aborted) return
      const ordered = [...items].sort((a, b) => Number(b.available) - Number(a.available) || Number(b.connected) - Number(a.connected))
      setTargets(ordered)
      setSelected(current => ordered.find(item => item.available && (item.id === current || item.alias_ids?.includes(current)))?.id
        ?? ordered.find(item => item.available)?.id ?? '')
    }, () => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [attempt, gateway])

  if (!gateway) return <Alert showIcon type="info" title={t('settings.mcp.codexManagement.unavailable')} />
  const loading = !targets && !error
  const installation = targets?.find(item => item.id === selected && item.available)

  return <div className={styles.panel} data-preview={installation ? true : undefined}>
    <section className={styles.installations} aria-labelledby={label}>
      <header className={styles.heading}>
        <h3 id={label}>{t('settings.mcp.codexManagement.importTarget')}</h3>
        <Button type="text" size="small" icon={<RefreshCw size={15} aria-hidden="true" />}
          title={t('codingAgent.refresh')} aria-label={t('codingAgent.refresh')}
          disabled={busy || loading} onClick={() => setAttempt(value => value + 1)} />
      </header>
      {loading && <p className={styles.empty} role="status">{t('settings.mcp.codexManagement.discoveringInstallations')}</p>}
      {error && <Alert showIcon type="error" title={t('settings.mcp.codexManagement.discoveryFailed')} />}
      {targets && targets.length > 0 && <fieldset className={styles.list} aria-labelledby={label} disabled={busy}>
        {targets.map(item => <CodexInstallationCard key={item.id} item={item} group={label}
          selected={selected === item.id} onSelect={() => setSelected(item.id)} />)}
      </fieldset>}
      {targets && !targets.some(item => item.available) && <Alert showIcon type="info" title={t('settings.mcp.codexManagement.noInstallations')} />}
    </section>
    {installation && <CodexImportPreview key={installation.id} gateway={gateway} installation={installation.id}
      credential={credential} onBusy={onBusy} />}
  </div>
}

function CodexInstallationCard({ item, group, selected, onSelect }: {
  item: CodexMcpTarget
  group: string
  selected: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation()
  const version = item.version.replace(/^codex-cli\s+/i, '')

  return <label className={styles.option}>
    <input type="radio" name={group} value={item.id} checked={selected} disabled={!item.available} onChange={onSelect} />
    <span className={styles.card}>
      <span className={styles.mark}><CodexMark size={22} /></span>
      <span className={styles['card-content']}>
        <span className={styles['card-title']}><strong>Codex</strong>
          {version && <span className={styles.version} title={version}>{version}</span>}
        </span>
        <span className={styles['card-detail']}>
          {item.kind !== 'connected' && <span>{t(`settings.mcp.codexManagement.installationKind.${item.kind}`, { defaultValue: item.kind })}</span>}
          {item.connected && <span className={styles.connected}>{t('settings.mcp.codexManagement.currentConnection')}</span>}
          {!item.available && <span>{t('settings.mcp.codexManagement.installationUnavailable')}</span>}
        </span>
        {item.path && <code className={styles.executable} title={item.path}>{item.path}</code>}
      </span>
      <span className={styles.indicator} aria-hidden="true">{selected && <Check size={12} strokeWidth={2.5} />}</span>
    </span>
  </label>
}

function CodexImportPreview({ gateway, installation, credential, onBusy }: {
  gateway: CodexMcpGateway
  installation: string
  credential: McpClientToken
  onBusy: (busy: boolean) => void
}) {
  const { t } = useTranslation()
  const { notification } = AntdApp.useApp()
  const label = useId()
  const target = useMemo<CodexMcpSelection>(() => ({ engine_id: 'codex', installation_id: installation }), [installation])
  const config = useCodexMcpConfiguration(gateway, target)
  const preview = config.configuration
  const [selection, setSelection] = useState('')
  const writable = preview?.entries.filter(entry => entry.writable) ?? []
  const name = selection && (selection === preview?.default_name || writable.some(entry => entry.name === selection))
    ? selection : writable[0]?.name ?? preview?.default_name
  const blocked = config.saving || config.reading || Boolean(config.readError)

  async function apply() {
    if (!preview || !name || blocked) return
    setSelection(name)
    onBusy(true)
    try {
      const receipt = await config.submit({
        ...target, action: 'apply_configuration', name, target_id: preview.target_id, expected_config_version: preview.version,
        token: credential.token, client_id: credential.client.id, expected_client_revision: credential.client.revision,
      })
      if (!receipt || receipt.state === 'uncertain') return
      const imported = receipt.state === 'applied' || receipt.state === 'pending_verification'
      notification.open({
        key: `codex-mcp-import:${label}`,
        type: imported ? 'success' : 'warning',
        role: imported ? 'status' : 'alert',
        title: t(imported ? 'settings.mcp.codexManagement.importReceipt.success' : 'settings.mcp.codexManagement.importReceipt.written'),
        description: t(`settings.mcp.codexManagement.importReceipt.${receipt.state}`, { name }),
        className: termousNotificationClassName,
        duration: 5,
      })
    } finally {
      onBusy(false)
    }
  }

  return <section className={styles.preview} aria-labelledby={label} aria-busy={config.reading || config.saving}>
    <h3 id={label}>{t('settings.mcp.codexManagement.writePreview')}</h3>
    {config.readError && <Alert showIcon type="error" title={t(config.readError === 'CODING_AGENT_MCP_UNSUPPORTED'
      ? 'settings.mcp.codexManagement.unsupported' : 'settings.mcp.codexManagement.previewFailed')}
      action={<Button size="small" onClick={() => void config.reload()}>{t('codingAgent.refresh')}</Button>} />}
    {!preview && config.reading && <div className={styles['preview-loading']}>
      <span role="status">{t('settings.mcp.codexManagement.reading')}</span>
      <div aria-hidden="true">
        <Skeleton active title={false} paragraph={{ rows: 2, width: ['86%', '52%'] }}
          classNames={{ paragraph: styles['preview-placeholder'] }} />
      </div>
    </div>}
    {preview && <dl className={styles.details}>
      <dt>{t('settings.mcp.codexManagement.configPath')}</dt>
      <dd><code title={preview.path}>{preview.path}</code></dd>
      <dt id={`${label}-name`}>{t('settings.mcp.codexManagement.registration')}</dt>
      <dd>{writable.length > 1 ? <Select aria-labelledby={`${label}-name`} className={styles['registration-select']} size="small"
        value={name} disabled={blocked} options={writable.map(entry => ({ value: entry.name, label: entry.name }))}
        onChange={setSelection} /> : <code>{name}</code>}</dd>
      <dt>{t('settings.mcp.codexManagement.client')}</dt>
      <dd>
        <strong>{credential.client.name}</strong>
        <span className={styles['permission-summary']}>
          <McpScopePreview scopes={credential.client.scopes} variant="count" />
          {credential.client.approval_bypass && <Tag>{t('settings.mcp.approvalBypass')}</Tag>}
        </span>
      </dd>
    </dl>}
    {preview?.entries.some(entry => !entry.writable) && <Alert showIcon type="info" title={t('settings.mcp.codexManagement.overrideHint')} />}
    {config.actionError && <Alert showIcon type="error" title={t(config.actionError === 'CODING_AGENT_CONFLICT'
      ? 'settings.mcp.codexManagement.conflict' : 'settings.mcp.codexManagement.importFailed')} />}
    {config.result?.state === 'uncertain' && <Alert
      showIcon
      type="warning"
      title={t('settings.mcp.codexManagement.importReceipt.unconfirmed')}
      description={t('settings.mcp.codexManagement.importReceipt.uncertain')}
    />}
    {preview && <div className={styles.submit}>
      <Button type="primary" icon={<ArrowDownToLine size={15} />} loading={config.saving} disabled={blocked}
        onClick={() => void apply()}>
        {t(config.saving ? 'settings.mcp.codexManagement.importing' : 'settings.mcp.codexManagement.import')}
      </Button>
    </div>}
  </section>
}
