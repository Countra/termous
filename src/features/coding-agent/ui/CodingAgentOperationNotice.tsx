import { Button } from 'antd'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentOperation } from '#common/coding-agent'
import { FeedbackMessage } from '#shared/ui'
import { CodingAgentFeedbackNotice } from './primitives/CodingAgentFeedbackNotice'

export function CodingAgentOperationNotice({ id, operation, check, dismiss }: {
  id: string
  operation: CodingAgentOperation
  check: () => Promise<void>
  dismiss: () => void
}) {
  const { t } = useTranslation()
  const [checking, setChecking] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const checkingRef = useRef(false)
  const action = t(`codingAgent.diagnostic.actions.${operation.action}`, { defaultValue: t('codingAgent.diagnostic.action') })

  async function read() {
    if (checkingRef.current) return
    checkingRef.current = true
    setChecking(true)
    setCheckFailed(false)
    try {
      await check()
    } catch {
      setCheckFailed(true)
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }

  if (operation.state === 'failed' && operation.error) {
    return <CodingAgentFeedbackNotice id={id} feedback={{ operation: operation.action, message: operation.error }} dismiss={dismiss} />
  }
  if (operation.state === 'completed' || operation.state === 'failed') {
    return <FeedbackMessage id={id} type={operation.state === 'completed' ? 'success' : 'error'} duration={0}
      title={t(`codingAgent.diagnostic.${operation.state}`, { action })} onClose={dismiss} />
  }
  return <FeedbackMessage id={id} type="warning" title={t('codingAgent.diagnostic.pending', { action })}
    description={t(checkFailed ? 'codingAgent.diagnostic.checkFailed' : 'codingAgent.diagnostic.pendingBody')}
    action={<Button size="small" loading={checking} onClick={() => void read()}>{t('codingAgent.checkOperation')}</Button>} />
}
