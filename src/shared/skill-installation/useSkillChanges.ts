import { useRef, useState } from 'react'
import type { SkillInstallBridge, SkillInstallError, SkillInstallPlan, SkillInstallResult, SkillInstallSelection } from '#common/contracts'

export function useSkillChanges(bridge: SkillInstallBridge | undefined, onChanged: () => void) {
  const [busy, setBusy] = useState('')
  const [plan, setPlan] = useState<SkillInstallPlan>()
  const [result, setResult] = useState<SkillInstallResult>()
  const [error, setError] = useState<SkillInstallError>()
  const running = useRef(false)

  async function run(key: string, operation: (gateway: SkillInstallBridge & { management: NonNullable<SkillInstallBridge['management']> }) => Promise<void>) {
    if (!bridge?.management || running.current) return
    running.current = true
    setBusy(key)
    setError(undefined)
    setResult(undefined)
    try { await operation({ ...bridge, management: bridge.management }) } catch { setError('io_error') } finally {
      running.current = false
      setBusy('')
    }
  }

  async function commit(gateway: SkillInstallBridge, selected: SkillInstallPlan, replace: boolean) {
    const response = await gateway.install({ plan_id: selected.id, policy: replace ? 'replace' : 'safe' })
    if (response.ok) setResult(response.value)
    else setError(response.error)
    onChanged()
  }

  function execute(key: string, selection: SkillInstallSelection, action: 'apply' | 'review' | 'remember') {
    return run(key, async (gateway) => {
      setPlan(undefined)
      const prepared = await gateway.management.prepare(selection)
      if (!prepared.ok) { setError(prepared.error); return }
      if (action === 'review') { setPlan(prepared.value); return }
      if (action === 'apply') { await commit(gateway, prepared.value, false); return }
      const remembered = await gateway.management.remember(prepared.value.id)
      if (!remembered.ok) setError(remembered.error)
      onChanged()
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
      if (!moved.ok) setError(moved.error)
      else if (moved.value) onChanged()
    })
  }

  return { busy, plan, result, error, execute, applyReview, relocate, closeReview: () => setPlan(undefined) }
}
