import { Button } from 'antd'
import { Check, Copy } from 'lucide-react'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { decodeCodingAgentDiagnostic, type CodingAgentDiagnostic } from '#common/coding-agent'
import { writeClipboardText } from '#shared/clipboard'
import { DisclosureIcon, FeedbackMessage } from '#shared/ui'
import type { CodingAgentFeedback } from '../../model/feedback'
import styles from './CodingAgentFeedbackNotice.module.scss'

const reasonForCode: Record<string, string> = {
  REQUEST_TIMEOUT: 'timeout',
  NETWORK_ERROR: 'network_error',
  CODING_AGENT_SESSION_IN_USE: 'session_in_use',
  CODING_AGENT_SUBAGENT_READ_ONLY: 'subagent_read_only',
  CODING_AGENT_QUEUE_UNSUPPORTED: 'unsupported',
  coding_workbench_unsupported: 'unsupported',
  coding_access_denied: 'permission_denied',
  coding_state_changed: 'stale',
  coding_busy: 'busy',
  remote_failed: 'failed',
}

export function CodingAgentFeedbackNotice({ feedback, id, action, dismiss, duration, type = 'error' }: {
  feedback: CodingAgentFeedback
  id?: string
  action?: ReactNode
  dismiss?: () => void
  duration?: number
  type?: 'error' | 'warning'
}) {
  const { t } = useTranslation()
  const { operation } = feedback
  const diagnostic = useMemo(() => decodeCodingAgentDiagnostic(feedback.diagnostic), [feedback.diagnostic])
  const code = feedback.code ?? feedback.message
  const reason = diagnostic?.reason ?? (Object.prototype.hasOwnProperty.call(reasonForCode, code) ? reasonForCode[code] : undefined)
  const fallback = feedback.message || t('codingAgent.diagnostic.reasons.failed')
  const summary = code === 'coding_request_too_large' ? t('codingAgent.remoteRequestTooLarge')
    : code === 'coding_settings_conflict' || reason === 'settings_conflict' ? t('codingAgent.reasoningChanged')
    : reason && reason !== 'invalid_params' ? t(`codingAgent.diagnostic.reasons.${reason}`, { defaultValue: fallback }) : fallback
  const description = useMemo(() => <div className={styles.body}>
    <p className={styles.summary}>{summary}</p>
    {diagnostic && <CodingAgentDiagnosticDetails value={diagnostic} />}
  </div>, [diagnostic, summary])

  return <FeedbackMessage id={id} type={type} action={action} onClose={dismiss} duration={duration}
    title={t(`codingAgent.diagnostic.operations.${operation}`, { defaultValue: t('codingAgent.diagnostic.operations.command') })}
    description={description} />
}

function CodingAgentDiagnosticDetails({ value }: { value: CodingAgentDiagnostic }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [copyState, setCopyState] = useState<'copied' | 'copyFailed'>()
  const panelId = useId()
  const fields = Object.entries(value).filter(([, field]) => field !== undefined)

  async function copyDiagnostic() {
    try {
      await writeClipboardText(fields.map(([label, field]) => `${label}=${field}`).join('\n'))
      setCopyState('copied')
    } catch {
      setCopyState('copyFailed')
    }
  }

  return <div className={styles.details}>
    <button type="button" className={styles.toggle} aria-controls={panelId} aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
      <DisclosureIcon expanded={expanded} />{t('codingAgent.diagnostic.details')}
    </button>
    <div id={panelId} className={styles.panel} hidden={!expanded}>
      <dl className={styles.fields}>
        {fields.map(([label, field]) => <div key={label}>
          <dt>{t(`codingAgent.diagnostic.fields.${label}`, { defaultValue: label })}</dt>
          <dd><code>{field}</code></dd>
        </div>)}
      </dl>
      <div className={styles.tools}>
        {copyState === 'copyFailed' && <span role="status">{t('codingAgent.copyFailed')}</span>}
        <Button size="small" type="text" aria-label={t('codingAgent.diagnostic.copy')}
          icon={copyState === 'copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          onClick={() => void copyDiagnostic()}>{copyState === 'copied' ? <span role="status">{t('codingAgent.copied')}</span> : t('codingAgent.diagnostic.copy')}</Button>
      </div>
    </div>
  </div>
}
