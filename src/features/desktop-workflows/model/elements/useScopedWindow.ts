import { useEffect, useRef, useState } from 'react'
import { hostDesktopTargetKey, type HostDesktopTarget, type WindowResolution, type WindowRule } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { workflowFailure } from '../failure'
import { useElementSources } from './useElementSources'

export function useScopedWindow(gateway: WorkflowElementGateway | undefined, editingID: string | undefined, scopeID: string | undefined,
  rule: WindowRule | undefined, selected: HostDesktopTarget | undefined, enabled: boolean) {
  const [result, setResult] = useState<{ key: string; resolution: WindowResolution }>()
  const ruleKey = JSON.stringify([editingID, scopeID, rule])
  const currentRule = useRef(rule)
  currentRule.current = rule
  const manual = !!selected
  useEffect(() => {
    const rule = currentRule.current
    if (!enabled || !scopeID || !rule || manual || !gateway?.resolveWindows) return
    const controller = new AbortController()
    void gateway.resolveWindows([{ scope_id: scopeID, rule }], controller.signal).then(([resolution]) => {
      if (resolution && !controller.signal.aborted) setResult({ key: ruleKey, resolution })
    }, reason => {
      if (!controller.signal.aborted) {
        console.warn('[termous:workflow] 窗口规则解析失败', workflowFailure(reason).code)
        setResult({ key: ruleKey, resolution: { scope_id: scopeID, state: 'unavailable' } })
      }
    })
    return () => controller.abort()
  }, [enabled, gateway, ruleKey, scopeID, manual])
  const resolution = enabled && result?.key === ruleKey ? result.resolution : undefined
  const target = selected ?? resolution?.selected?.target
  const targetKey = target && hostDesktopTargetKey(target)
  const { sources } = useElementSources(gateway, enabled && !!targetKey, true)
  const live = targetKey && sources.find(source => hostDesktopTargetKey(source.target) === targetKey)
  return { target: live ? live.target : target, resolution }
}
