import { useCallback, useRef, useState } from 'react'
import type { SkillInstallBridge, SkillInstallError, SkillInstallPlan, SkillInstallRemovalRequest, SkillInstallRemovalResult, SkillInstallResult, SkillInstallSelection } from '#common/contracts'

export type SkillFeedback =
  | { kind: 'install' | 'change'; result: SkillInstallResult }
  | { kind: 'remove'; result: SkillInstallRemovalResult; mode: SkillInstallRemovalRequest['mode'] }
  | { kind: 'error'; error: SkillInstallError; operation?: 'directory' | 'install' | 'remove' }
  | { kind: 'remembered' | 'relocated' }

export interface SkillFeedbackNotice {
  revision: number
  outcome: SkillFeedback
}

export function useSkillChanges(bridge: SkillInstallBridge | undefined, onChanged: () => void) {
  const [busy, setBusy] = useState('')
  const [plan, setPlan] = useState<SkillInstallPlan>()
  const [feedback, setFeedback] = useState<SkillFeedbackNotice>()
  const feedbackRevision = useRef(0)
  const running = useRef(false)
  const reportFeedback = useCallback((outcome?: SkillFeedback) => {
    setFeedback(outcome && { revision: ++feedbackRevision.current, outcome })
  }, [])
  const dismissFeedback = useCallback((dismissed: SkillFeedbackNotice) => {
    setFeedback(current => current === dismissed ? undefined : current)
  }, [])
  const closeReview = useCallback(() => setPlan(undefined), [])

  async function run(key: string, operation: (gateway: SkillInstallBridge & { management: NonNullable<SkillInstallBridge['management']> }) => Promise<void>) {
    if (!bridge?.management || running.current) return
    running.current = true
    setBusy(key)
    setFeedback(undefined)
    try {
      await operation({ ...bridge, management: bridge.management })
    } catch {
      reportFeedback({ kind: 'error', error: 'io_error' })
    } finally {
      running.current = false
      setBusy('')
    }
  }

  async function commit(gateway: SkillInstallBridge, selected: SkillInstallPlan, replace: boolean) {
    try {
      const response = await gateway.install({ plan_id: selected.id, policy: replace ? 'replace' : 'safe' })
      reportFeedback(response.ok ? { kind: 'change', result: response.value } : { kind: 'error', error: response.error })
    } finally {
      // 写入结果未确认时也要回读，磁盘可能已经发生变化。
      onChanged()
    }
  }

  function execute(key: string, selection: SkillInstallSelection, action: 'apply' | 'review' | 'remember') {
    return run(key, async (gateway) => {
      setPlan(undefined)
      const prepared = await gateway.management.prepare(selection)
      if (!prepared.ok) { reportFeedback({ kind: 'error', error: prepared.error }); return }
      if (action === 'review') { setPlan(prepared.value); return }
      if (action === 'apply') { await commit(gateway, prepared.value, false); return }
      try {
        const remembered = await gateway.management.remember(prepared.value.id)
        reportFeedback(remembered.ok ? { kind: 'remembered' } : { kind: 'error', error: remembered.error })
      } finally {
        onChanged()
      }
    })
  }

  function applyReview(replace: boolean) {
    if (!plan) return Promise.resolve()
    return run(plan.installation?.id ?? plan.id, async gateway => {
      setPlan(undefined)
      await commit(gateway, plan, replace)
    })
  }

  function relocate(id: string) {
    return run(id, async gateway => {
      const moved = await gateway.management.relocate(id)
      if (!moved.ok) {
        reportFeedback({ kind: 'error', error: moved.error })
      } else if (moved.value) {
        reportFeedback({ kind: 'relocated' })
        onChanged()
      }
    })
  }

  function remove(request: SkillInstallRemovalRequest) {
    return run(request.installation_id, async ({ management }) => {
      if (!management.remove) return
      try {
        const response = await management.remove(request)
        reportFeedback(response.ok
          ? { kind: 'remove', result: response.value, mode: request.mode }
          : { kind: 'error', error: response.error, operation: 'remove' })
      } catch {
        reportFeedback({ kind: 'error', error: 'io_error', operation: 'remove' })
      } finally {
        onChanged()
      }
    })
  }

  return { busy, plan, feedback, reportFeedback, dismissFeedback, execute, applyReview, relocate, remove, closeReview }
}
