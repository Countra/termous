import { useLayoutEffect, useState, type RefObject } from 'react'

// 命令台可调整高度，浮层挂在抽屉外。按按钮上下较宽裕的一侧计算，预留浮层内边距和窗口边距。
export function useCommandPopoverSpace(trigger: RefObject<HTMLButtonElement | null>, open: boolean) {
  const [space, setSpace] = useState(440)
  useLayoutEffect(() => {
    if (!open) return
    function measure() {
      const box = trigger.current?.getBoundingClientRect()
      if (box) setSpace(Math.max(100, Math.max(box.top, window.innerHeight - box.bottom) - 46))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open, trigger])
  return space
}
