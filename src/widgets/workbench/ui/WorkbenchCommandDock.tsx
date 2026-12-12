import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CommandDockResizeHandle } from './CommandDockResizeHandle'
import styles from './WorkbenchPage.module.scss'

interface WorkbenchCommandDockProps {
  open: boolean
  height: number
  onHeightChange: (height: number) => void
  children: ReactNode
}

export function WorkbenchCommandDock({ open, height, onHeightChange, children }: WorkbenchCommandDockProps) {
  const slot = useRef<HTMLDivElement>(null)
  const [retained, setRetained] = useState(open)

  useLayoutEffect(() => {
    if (open) {
      setRetained(true)
      return
    }
    // 只等待外层实际发生的收起动画。反向展开时废弃旧回调，避免误卸载编辑器。
    const collapse = slot.current?.getAnimations?.().find(animation =>
      'transitionProperty' in animation && animation.transitionProperty === 'height')
    if (!collapse) {
      setRetained(false)
      return
    }
    let current = true
    const finish = () => { if (current) setRetained(false) }
    void collapse.finished.then(finish, finish)
    return () => { current = false }
  }, [open])

  return (
    <div
      ref={slot}
      id="command-dispatch-drawer"
      className={[styles['terminal-command-dock-slot'], open ? styles['is-open'] : ''].filter(Boolean).join(' ')}
    >
      <CommandDockResizeHandle open={open} preferredHeight={height} onHeightChange={onHeightChange} />
      <div className={styles['terminal-command-content']} inert={!open}>
        {open || retained ? children : null}
      </div>
    </div>
  )
}
