import { useLayoutEffect, useRef, useState } from 'react'
import type { CloudQRLogin } from '#common/contracts'

export function useQRCountdown(item?: CloudQRLogin) {
  const id = item?.id
  const expiresAt = item?.expires_at
  const seconds = item?.remaining_seconds ?? 0
  const clock = useRef<{ id: string; expiresAt: string; deadline: number } | undefined>(undefined)
  const [remaining, setRemaining] = useState(seconds)

  useLayoutEffect(() => {
    if (!id || !expiresAt) {
      clock.current = undefined
      return
    }
    // Core 只传整数秒，状态推送时间也不固定。同一码沿用首次基准，休眠后只向前校准。
    const estimate = performance.now() + seconds * 1000
    const previous = clock.current
    const deadline = previous?.id === id && previous.expiresAt === expiresAt
      && seconds > 0 && previous.deadline - estimate < 1000 ? previous.deadline : estimate
    clock.current = { id, expiresAt, deadline }
    let timer: number | undefined
    function tick() {
      window.clearTimeout(timer)
      if (document.hidden) return
      const ms = Math.max(0, deadline - performance.now())
      const next = Math.ceil(ms / 1000)
      setRemaining(next)
      if (next > 0) timer = window.setTimeout(tick, Math.ceil(ms - (next - 1) * 1000))
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [id, expiresAt, seconds])
  return remaining
}
