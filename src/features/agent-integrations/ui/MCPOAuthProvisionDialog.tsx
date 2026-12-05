import { useState } from 'react'
import { Button } from 'antd'
import { ArrowRight, Check, Info, LogIn } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentIntegrationSource, AgentIntegrationsGateway } from '#entities/agent-integrations'
import { useMCPOAuthProvision, type MCPOAuthIntent } from '../model/useMCPOAuthProvision'
import { MCPProvisionSurface } from './MCPProvisionSurface'
import styles from './MCPProvisionDialog.module.scss'

export function MCPOAuthProvisionDialog({ source, gateway, initialIntent, requireAuthorization, note, onNext, onClose, onChanged }: {
  source: AgentIntegrationSource
  gateway: AgentIntegrationsGateway
  initialIntent: MCPOAuthIntent
  requireAuthorization: boolean
  note?: string
  onNext?: () => void
  onClose(): void
  onChanged(): void
}) {
  const { t } = useTranslation()
  const [intent, setIntent] = useState(initialIntent)
  const { current, phase, done, error, sync, willEnable, needsAuthorization, available, run, cancel } =
    useMCPOAuthProvision(source, gateway, intent, requireAuthorization, onChanged)
  const title = intent === 'enable' ? 'mcpPreparation.setupTitle'
    : intent === 'test' ? 'extensions.authentication.testTitle' : 'extensions.authentication.reauthorize'
  const status = phase ? t(`extensions.authentication.phase.${phase}`)
    : done ? t(willEnable ? 'mcpPreparation.done' : intent === 'test' ? 'extensions.authentication.verified' : 'extensions.authentication.authorized')
    : needsAuthorization ? t('extensions.authentication.pending') : t('extensions.authentication.authorized')
  let primary = 'mcpPreparation.activate'
  if (sync === 'unknown') primary = 'extensions.authentication.refreshStatus'
  else if (intent === 'test') primary = needsAuthorization ? 'extensions.authentication.goAuthorize' : 'extensions.test'
  else if (needsAuthorization) {
    primary = intent === 'reauthorize'
      ? willEnable ? 'extensions.authentication.reauthorizeAndResume' : 'extensions.authentication.reauthorize'
      : 'extensions.authentication.authorizeAndEnable'
  } else if (error && willEnable) primary = 'extensions.authentication.retryVerification'

  const start = () => {
    if (sync === 'unknown') { void run(true); return }
    if (intent === 'test' && needsAuthorization) { setIntent('reauthorize'); return }
    void run()
  }
  return <MCPProvisionSurface source={current} title={t(title)} status={status} busy={Boolean(phase)} done={done} error={error} note={note}
    onClose={onClose} closeDisabled={Boolean(phase)} actions={done
      ? <Button type="primary" icon={onNext ? <ArrowRight size={14} /> : <Check size={14} />} onClick={onNext ?? onClose}>{t(onNext ? 'mcpPreparation.next' : 'mcpPreparation.finish')}</Button>
      : <>
        {phase
          ? (phase === 'authorizing' || phase === 'verifying') && <Button onClick={cancel}>{t(phase === 'authorizing' ? 'extensions.authentication.cancelAuthorization' : 'extensions.cancel')}</Button>
          : <Button onClick={onClose}>{t(intent === 'enable' ? 'extensions.authentication.later' : 'mcpPreparation.close')}</Button>}
        {sync !== 'changed' && <Button type="primary" loading={Boolean(phase)} disabled={!available}
          icon={!phase && sync === 'current' && needsAuthorization ? <LogIn size={15} /> : undefined} onClick={start}>{t(primary)}</Button>}
      </>}>
    {!done && <p className={styles.policy}><Info size={14} /><span>{t(
      !available ? 'extensions.desktopRequired'
        : phase === 'authorizing' ? 'extensions.authentication.browserHint'
        : needsAuthorization && source.enabled && willEnable ? 'extensions.authentication.pauseHint'
        : needsAuthorization && intent !== 'test' ? 'extensions.authentication.browserHint'
        : needsAuthorization ? 'extensions.authentication.authorizeBeforeTest'
        : 'mcpPreparation.startHint',
    )}</span></p>}
  </MCPProvisionSurface>
}
