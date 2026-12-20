import { App } from 'antd'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { PreviewStepInput, PreviewStepResult, Step, WorkflowGateway } from '#entities/desktop-workflow'
import { workflowFailure } from '../../model/failure'
import { wasRequestRejected, workflowError } from '../../model/messages'
import { waitForPreview } from '../../model/previewTiming'
import type { TrialHold } from '../../model/workspace/types'

type PreviewRefresh = 'none' | 'refresh' | 'expired'

export function usePreviewStepExecution(execute: WorkflowGateway['executePreviewStep'], step: Step | undefined, onHold?: (hold?: TrialHold) => void) {
  const { message, modal } = App.useApp()
  const { t } = useTranslation()
  const active = useRef(step)
  useEffect(() => { active.current = step }, [step])
  // 只有协议桌面会保留输入权。无法核对回执时关闭旧附着，只重新取图，不重放输入。
  const recover = onHold ? 'expired' : 'refresh'
  return execute && (async (id: string, input: PreviewStepInput, signal: AbortSignal, selected = () => true): Promise<PreviewRefresh> => {
    const current = () => selected() && !!active.current &&
      (active.current === input.step || JSON.stringify(active.current) === JSON.stringify(input.step))
    let result: PreviewStepResult
    try {
      result = await execute(id, input, signal)
      signal.throwIfAborted()
      if (result.state === 'awaiting_confirmation' && result.confirmation) {
        onHold?.(undefined)
        const decline = async (): Promise<PreviewRefresh> => {
          signal.throwIfAborted()
          const reply = await execute(id, { client_request_id: crypto.randomUUID(), release: input.client_request_id }, signal)
          return reply.state === 'released' ? 'none' : 'expired'
        }
        if (!current()) return await decline()
        const dialog = modal.confirm({
          title: t('desktopWorkflow.previewStep.takeover'),
          content: t(result.impact === 'viewer' ? 'desktopWorkflow.previewStep.viewer' : 'desktopWorkflow.previewStep.control'),
          okText: t('desktopWorkflow.previewStep.takeover'),
          cancelText: t('desktopWorkflow.cancel'),
        })
        // 销毁对话框不保证触发 onCancel。切换来源或确认超时后也要结束当前操作。
        let dismiss!: () => void
        const cancelled = new Promise<boolean>(resolve => { dismiss = () => { resolve(false); dialog.destroy() } })
        const timeout = setTimeout(dismiss, 120_000)
        signal.addEventListener('abort', dismiss, { once: true })
        try {
          if (!await Promise.race([dialog, cancelled]) || !current()) return await decline()
        } finally {
          clearTimeout(timeout)
          signal.removeEventListener('abort', dismiss)
        }
        signal.throwIfAborted()
        result = await execute(id, { ...input, confirmation: result.confirmation }, signal)
        signal.throwIfAborted()
      }
    } catch (error) {
      signal.throwIfAborted()
      if (wasRequestRejected(error)) {
        void message.error(workflowError(error, t))
        return workflowFailure(error).code === 'desktop_workflow_not_found' ? 'expired' : 'none'
      }
      void message.warning(t('desktopWorkflow.previewStep.uncertain'))
      return recover
    }
    const cleanup = result.cleanup_error && t(`desktopWorkflow.errors.${result.cleanup_error}`)
    const ms = result.hold_ms
    onHold?.(result.state === 'accepted' && !cleanup && ms && ms > 0
      ? { request: input.client_request_id, ms, until: Date.now() + ms } : undefined)
    if (result.state === 'accepted') {
      if (cleanup) void message.warning(`${t('desktopWorkflow.previewStep.executed')} · ${cleanup}`)
      else void message.success(t('desktopWorkflow.previewStep.executed'))
      // 回执确认输入已送达，界面可能还未重绘。仅延后本次取图，不延后控制权计时。
      if (!current()) return 'none'
      await waitForPreview(400, signal)
      return cleanup ? recover : current() ? 'refresh' : 'none'
    }
    if (result.state !== 'not_dispatched') {
      void message.warning(t('desktopWorkflow.previewStep.uncertain'))
      if (cleanup) void message.warning(cleanup)
      return recover
    }
    const specific = result.error_code === 'desktop_workflow_invalid' ? 'desktopWorkflow.previewStep.invalid'
      : result.error_code === 'desktop_control_locked' || result.error_code === 'desktop_control_already_held' ? 'desktopWorkflow.previewStep.inUse' : undefined
    const fallback = t('desktopWorkflow.previewStep.failed')
    const reason = specific ? t(specific) : result.error_code ? t(`desktopWorkflow.errors.${result.error_code}`, { defaultValue: fallback }) : fallback
    void message.error(reason)
    if (cleanup) void message.warning(cleanup)
    if (cleanup || ['desktop_control_stale', 'desktop_generation_stale', 'desktop_display_stale'].includes(result.error_code ?? '')) return 'expired'
    return result.error_code === 'desktop_capture_window_minimized' ? 'refresh' : 'none'
  })
}
