import { Button } from 'antd'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { FeedbackMessage } from '#shared/ui'
import type { useCodingAgent } from '../model/useCodingAgent'
import { CodingAgentFeedbackNotice } from './primitives/CodingAgentFeedbackNotice'

export function CodingAgentWorkspaceNotices({ state, creating, futureTarget }: {
  state: ReturnType<typeof useCodingAgent>
  creating: boolean
  futureTarget: boolean
}) {
  const { t } = useTranslation()
  const { feedback, initialized, connected, selected, reading } = state
  const current = useRef(state)
  useLayoutEffect(() => { current.current = state }, [state])
  // 会话流持续刷新工作台。只在按钮可用状态变化时更新已有的通知动作。
  const actions = useMemo(() => {
    const retry = t('codingAgent.diagnostic.retryRead')
    return {
      connection: <Button size="small" onClick={() => void current.current.retryConnection()}>{retry}</Button>,
      settings: <Button size="small" onClick={() => current.current.retrySettings()}>{retry}</Button>,
      sessions: <Button size="small" onClick={() => current.current.retrySessions()}>{retry}</Button>,
      moreSessions: <Button size="small" onClick={() => void current.current.moreSessions()}>{retry}</Button>,
      models: <Button size="small" onClick={() => current.current.retryModels()}>{retry}</Button>,
      session: <Button size="small" onClick={() => current.current.refreshSelectedSession()}>{retry}</Button>,
      history: <Button size="small" disabled={reading} onClick={() => current.current.retryHistory()}>{retry}</Button>,
      older: <Button size="small" disabled={reading} onClick={() => void current.current.older()}>{t('codingAgent.retryOlderHistory')}</Button>,
    }
  }, [reading, t])
  const sessionReads = selected ? [
    { feedback: feedback.session, action: actions.session },
    { feedback: feedback.history, action: actions.history },
    { feedback: feedback.older_history, action: actions.older },
  ] : []
  const reads = connected ? [
    { feedback: feedback.sessions, action: actions.sessions },
    { feedback: feedback.more_sessions, action: actions.moreSessions },
    { feedback: feedback.models, action: actions.models },
    ...sessionReads,
  ] : []
  return <>
    {initialized && state.error && state.snapshot.connection.diagnostic?.reason !== 'cleanup_failed' &&
      <CodingAgentFeedbackNotice feedback={{ operation: 'command', message: state.error }} dismiss={() => state.setError('')} />}
    {initialized && feedback.connection && <CodingAgentFeedbackNotice id={`read:${feedback.connection.revision}`} feedback={feedback.connection}
      action={feedback.connection.operation === 'snapshot' && actions.connection} />}
    {connected && state.settingsError && <FeedbackMessage type="warning" id="settings-read"
      title={t('codingAgent.diagnostic.operations.settings_read')} description={state.settingsError}
      action={actions.settings} />}
    {reads.map(({ feedback: failure, action }) => failure &&
      <CodingAgentFeedbackNotice key={failure.revision} id={`read:${failure.revision}`} feedback={failure} action={action} />)}
    {[feedback.workspace_action, selected ? feedback.session_action : undefined, selected ? feedback.composer : undefined, creating ? feedback.create : undefined]
      .map(failure => failure && <CodingAgentFeedbackNotice key={failure.revision} id={`write:${failure.revision}`} feedback={failure} />)}
    {futureTarget && <FeedbackMessage type="info" title={t('codingAgent.futureTarget')} />}
  </>
}
