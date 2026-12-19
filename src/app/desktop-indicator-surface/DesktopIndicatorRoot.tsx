import { useEffect, useState } from 'react'
import type { DesktopIndicatorState } from '#common/contracts'
import { getDesktopIndicatorBridge } from '#shared/bridge'
import { DesktopIndicator } from '#features/desktop-control'
import { TermousUiProvider } from '#app/ui-runtime'
import styles from './DesktopIndicatorRoot.module.scss'

export default function DesktopIndicatorRoot() {
  const bridge = getDesktopIndicatorBridge()
  const [state, setState] = useState<DesktopIndicatorState | null>(null)
  useEffect(() => {
    document.documentElement.classList.add(styles.surface)
    if (!bridge) return () => document.documentElement.classList.remove(styles.surface)
    let active = true
    // 鼠标换边不会推进 Core 修订号。同一修订允许连续推送，初始快照只补尚未收到的状态。
    let revision = -1
    const stop = bridge.subscribe(value => {
      if (!active || value.revision < revision) return
      revision = value.revision
      setState(value)
    })
    void bridge.state().then(value => {
      if (!active || value.revision <= revision) return
      revision = value.revision
      setState(value)
    }).catch(() => { if (active && revision < 0) setState(null) })
    return () => { active = false; stop(); document.documentElement.classList.remove(styles.surface) }
  }, [bridge])
  if (!state || !bridge) return null
  return <TermousUiProvider theme={state.theme} language={state.language}>
    <DesktopIndicator key={`${state.instance_id}:${state.control?.reference}`} state={state} bridge={bridge} />
  </TermousUiProvider>
}
