import { useState } from 'react'
import { Button, Skeleton } from 'antd'
import { ArrowRight, Check, Info, Package } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentIntegrationSource, AgentIntegrationsGateway } from '#entities/agent-integrations'
import { useMCPProvision, type ProvisionOperation } from '../model/useMCPProvision'
import type { MCPOAuthIntent } from '../model/useMCPOAuthProvision'
import { httpMCPAuth } from '../model/mcpAuthentication'
import { MCPProvisionSurface } from './MCPProvisionSurface'
import { MCPOAuthProvisionDialog } from './MCPOAuthProvisionDialog'
import styles from './MCPProvisionDialog.module.scss'

export function MCPProvisionDialog({ sources, gateway, onClose, onChanged, operation = 'enable', oauthIntent = 'enable', requireAuthorization = false }: {
  operation?: ProvisionOperation
  oauthIntent?: MCPOAuthIntent
  requireAuthorization?: boolean
  sources: AgentIntegrationSource[]
  gateway: AgentIntegrationsGateway
  onClose(): void
  onChanged(): void
}) {
  const { t } = useTranslation()
  // 固定本次确认的来源代次，父级刷新不能在成功后自动开启下一次升级。
  const [batch] = useState(sources)
  const [index, setIndex] = useState(0)
  const source = batch[index]
  const onNext = index + 1 < batch.length ? () => setIndex(index + 1) : undefined
  const note = batch.length > 1 ? t('mcpPreparation.batchPosition', { current: index + 1, total: batch.length }) : undefined
  if (operation === 'enable' && httpMCPAuth(source.mcp) === 'oauth') {
    return <MCPOAuthProvisionDialog key={source.id} source={source} gateway={gateway} initialIntent={oauthIntent} requireAuthorization={requireAuthorization}
      note={note} onNext={onNext} onClose={onClose} onChanged={onChanged} />
  }
  return <MCPStandardProvision source={source} gateway={gateway} operation={operation} note={note} onNext={onNext} onClose={onClose} onChanged={onChanged} />
}

function MCPStandardProvision({ source, gateway, operation, note, onNext, onClose, onChanged }: {
  source: AgentIntegrationSource
  gateway: AgentIntegrationsGateway
  operation: ProvisionOperation
  note?: string
  onNext?: () => void
  onClose(): void
  onChanged(): void
}) {
  const { t } = useTranslation()
  const { dependency, busy, done, error, managed, needsInstall, cancelling, load, activate, cancel } = useMCPProvision(source, gateway, operation, onChanged)
  const installing = busy && dependency && ['preparing', 'verifying', 'resolving'].includes(dependency.state)
  const testOnly = operation === 'test'
  const title = t(testOnly ? 'extensions.authentication.testTitle' : operation === 'upgrade' ? 'mcpPreparation.upgradeTitle' : operation === 'repair' ? 'mcpPreparation.repairTitle' : 'mcpPreparation.setupTitle')
  const status = t(busy ? 'extensions.processing' : done ? testOnly ? 'extensions.authentication.verified' : 'mcpPreparation.done' : error ? 'mcpPreparation.incomplete' : needsInstall && dependency?.state !== 'ready' ? 'mcpPreparation.states.preview' : 'mcpPreparation.awaitingValidation')
  return <MCPProvisionSurface source={source} title={title} status={status} busy={busy} done={done} error={error} onClose={onClose}
    note={note ?? (installing ? t('mcpPreparation.backgroundInstall') : undefined)} actions={<>
      {!done && <Button onClick={onClose}>{t('mcpPreparation.close')}</Button>}
      {error && !busy && needsInstall && <Button onClick={() => void load()}>{t('mcpPreparation.retry')}</Button>}
      {installing && <Button loading={cancelling} onClick={() => void cancel()}>{t('mcpPreparation.cancelInstall')}</Button>}
      {done ? <Button type="primary" icon={onNext ? <ArrowRight size={14} /> : <Check size={14} />} onClick={onNext ?? onClose}>{t(onNext ? 'mcpPreparation.next' : 'mcpPreparation.finish')}</Button>
        : <Button type="primary" loading={busy} disabled={needsInstall && (!dependency || ['failed', 'cancelled', 'uncertain'].includes(dependency.state))} onClick={() => void activate()}>{t(testOnly ? 'extensions.test' : dependency?.state === 'preview' ? 'mcpPreparation.confirm' : 'mcpPreparation.activate')}</Button>}
    </>}>
      {managed && <section className={styles.section} aria-label={t('mcpPreparation.installationDetails')}>
        <h4>{t('mcpPreparation.installationDetails')}</h4>
        <div className={styles.installation}>
          {dependency ? <>
            <div className={styles.package}><Package size={17} /><code>{dependency.package.name}@{dependency.package.version}</code>
              <span className={styles['installation-state']} data-ready={dependency.state === 'ready' || undefined}>{t(`mcpPreparation.states.${dependency.state}`)}</span>
            </div>
            <dl className={styles.facts}>
              {dependency.root && <div><dt>{t('mcpPreparation.root')}</dt><dd><code>{dependency.root}</code></dd></div>}
              {dependency.package.entry && <div><dt>{t('mcpPreparation.entry')}</dt><dd><code>{dependency.package.entry}</code></dd></div>}
            </dl>
          </> : busy ? <Skeleton active title={false} paragraph={{ rows: 2 }} /> : <p className={styles.unavailable}>{t('mcpPreparation.installationUnavailable')}</p>}
          {needsInstall && !done && dependency?.state === 'preview' && <p className={styles['install-hint']}>{t('mcpPreparation.installPolicy')}</p>}
          {(operation === 'upgrade' || operation === 'repair') && !done && <p className={styles['install-hint']}>{t('mcpPreparation.candidatePolicy')}</p>}
        </div>
      </section>}
      {!done && <p className={styles.policy}><Info size={14} /><span>{t('mcpPreparation.startHint')}</span></p>}
  </MCPProvisionSurface>
}
