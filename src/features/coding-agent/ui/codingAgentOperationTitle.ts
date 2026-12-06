import type { TFunction } from 'i18next'
import type { CodingAgentOperation } from '#common/coding-agent'

export function codingAgentOperationTitle(t: TFunction, { action, state }: CodingAgentOperation) {
  if (state === 'completed') {
    return t(`codingAgent.diagnostic.success.${action}`, { defaultValue: t('codingAgent.diagnostic.completed') })
  }
  if (state === 'failed') {
    return t(`codingAgent.diagnostic.operations.${action}`, { defaultValue: t('codingAgent.diagnostic.operations.command') })
  }
  const label = t(`codingAgent.diagnostic.actions.${action}`, { defaultValue: t('codingAgent.diagnostic.action') })
  return t(state === 'submitted' ? 'codingAgent.diagnostic.submitted' : 'codingAgent.diagnostic.pending', { action: label })
}
