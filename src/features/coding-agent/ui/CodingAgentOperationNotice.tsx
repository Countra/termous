import { Button } from 'antd'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentOperation } from '#common/coding-agent'
import { FeedbackMessage } from '#shared/ui'
import { codingAgentOperationTitle } from './codingAgentOperationTitle'
import { CodingAgentFeedbackNotice } from './primitives/CodingAgentFeedbackNotice'

const receiptDuration = 8

export function CodingAgentOperationNotice({ id, operation, check, close }: {
  id: string
  operation: CodingAgentOperation
  check: () => Promise<void>
  close: () => void
}) {
  const { t } = useTranslation()
  const [checking, setChecking] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const checkingRef = useRef(false)
  const checkReceipt = useRef(check)
  useLayoutEffect(() => { checkReceipt.current = check }, [check])

  const read = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true
    setChecking(true)
    setCheckFailed(false)
    try {
      await checkReceipt.current()
    } catch {
      setCheckFailed(true)
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }, [])
  // 工作台持续接收事件。保持按钮身份稳定，避免每次重绘都重置提示的倒计时。
  const action = useMemo(() => <Button size="small" loading={checking} onClick={() => void read()}>{t('codingAgent.checkOperation')}</Button>, [checking, read, t])

  if (operation.state === 'failed' && operation.error) {
    return <CodingAgentFeedbackNotice id={id} feedback={{ operation: operation.action, message: operation.error }} duration={receiptDuration} dismiss={close} />
  }
  const title = codingAgentOperationTitle(t, operation)
  if (operation.state === 'completed') return <FeedbackMessage id={id} type="success" title={title} onClose={close} />
  if (operation.state === 'failed') return <FeedbackMessage id={id} type="error" title={title} duration={receiptDuration} onClose={close} />
  // 通知组件从限时切到常驻时会触发旧计时器，查询阶段使用独立标识。
  return <FeedbackMessage id={checking ? `${id}:checking` : id} type="warning" title={title} duration={checking ? 0 : receiptDuration}
    description={checkFailed ? t('codingAgent.diagnostic.checkFailed') : undefined} action={action} onClose={close} />
}
