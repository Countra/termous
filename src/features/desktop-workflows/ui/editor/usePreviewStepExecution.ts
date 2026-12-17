import { App } from 'antd'
import { useTranslation } from 'react-i18next'
import type { PreviewStepInput, PreviewStepResult, WorkflowGateway } from '#entities/desktop-workflow'
import { workflowFailure } from '../../model/failure'
import { wasRequestRejected, workflowError } from '../../model/messages'

type PreviewRefresh = 'none' | 'refresh' | 'expired'

export function usePreviewStepExecution(execute: WorkflowGateway['executePreviewStep']) {
  const { message } = App.useApp()
  const { t } = useTranslation()
  return execute && (async (id: string, input: PreviewStepInput, signal: AbortSignal): Promise<PreviewRefresh> => {
    let result: PreviewStepResult
    try {
      result = await execute(id, input, signal)
      signal.throwIfAborted()
    } catch (error) {
      signal.throwIfAborted()
      if (wasRequestRejected(error)) {
        void message.error(workflowError(error, t))
        return workflowFailure(error).code === 'desktop_workflow_not_found' ? 'expired' : 'none'
      }
      void message.warning(t('desktopWorkflow.previewStep.uncertain'))
      return 'refresh'
    }
    const cleanup = result.cleanup_error && t(`desktopWorkflow.errors.${result.cleanup_error}`)
    if (result.state === 'accepted') {
      if (cleanup) void message.warning(`${t('desktopWorkflow.previewStep.executed')} · ${cleanup}`)
      else void message.success(t('desktopWorkflow.previewStep.executed'))
      return 'refresh'
    }
    if (result.state !== 'not_dispatched') {
      void message.warning(t('desktopWorkflow.previewStep.uncertain'))
      if (cleanup) void message.warning(cleanup)
      return 'refresh'
    }
    const specific = result.error_code === 'desktop_workflow_invalid' ? 'desktopWorkflow.previewStep.invalid'
      : result.error_code === 'desktop_control_locked' || result.error_code === 'desktop_control_already_held' ? 'desktopWorkflow.previewStep.inUse' : undefined
    const fallback = t('desktopWorkflow.previewStep.failed')
    const reason = specific ? t(specific) : result.error_code ? t(`desktopWorkflow.errors.${result.error_code}`, { defaultValue: fallback }) : fallback
    void message.error(reason)
    if (cleanup) void message.warning(cleanup)
    return result.error_code === 'desktop_capture_window_minimized' ? 'refresh' : 'none'
  })
}
