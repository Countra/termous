import { useEffect, useEffectEvent } from 'react'

export interface PendingRegistration {
  receipt: string
  email: string
  expiresAt: number
}

// 回执只随本次表单存活。切回窗口立即复核，前台长时间等待时逐步降低频率。
export function useRegistrationWatch(
  pending: PendingRegistration | undefined,
  check: (receipt: string, signal: AbortSignal) => Promise<boolean>,
  finish: (verified: boolean) => void,
) {
  const query = useEffectEvent(check)
  const settle = useEffectEvent((source: PendingRegistration, verified: boolean) => {
    if (source === pending) finish(verified)
  })
  useEffect(() => {
    if (!pending) return
    const { receipt, expiresAt } = pending
    let timer: number | undefined
    let timeout: number | undefined
    let active: AbortController | undefined
    let closed = false
    let attempts = 0
    let lastStart = 0
    let recheck = false
    const stop = () => {
      closed = true
      window.clearTimeout(timer)
      window.clearTimeout(expiry)
      window.clearTimeout(timeout)
      active?.abort()
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
    const complete = (verified: boolean) => {
      stop()
      settle(pending, verified)
    }
    function schedule(delay: number) {
      window.clearTimeout(timer)
      if (closed || document.hidden || active) return
      timer = window.setTimeout(poll, delay)
    }
    function resume() {
      if (document.hidden) {
        window.clearTimeout(timer)
        window.clearTimeout(timeout)
        active?.abort()
      } else if (active) {
        // 恢复网络时旧请求可能尚未结束，合并成一次后续检查。
        recheck = true
      } else {
        const elapsed = Math.max(0, Date.now() - lastStart)
        schedule(attempts ? Math.max(0, 2000 - elapsed) : 0)
      }
    }
    async function poll() {
      if (closed || active || document.hidden) return
      if (Date.now() >= expiresAt) return complete(false)
      const controller = new AbortController()
      active = controller
      recheck = false
      lastStart = Date.now()
      attempts++
      let next = attempts < 6 ? 5000 : attempts < 20 ? 15000 : 30000
      timeout = window.setTimeout(() => controller.abort(), 8000)
      let verified = false
      try {
        verified = await query(receipt, controller.signal)
      } catch {
        // 网络异常时保留原有手动入口，不触发账号操作或重复提示。
        next = 30000
      } finally {
        window.clearTimeout(timeout)
        active = undefined
      }
      if (closed || document.hidden) return
      if (verified && !controller.signal.aborted) return complete(Date.now() < expiresAt)
      if (recheck) resume()
      else schedule(next)
    }
    const expiry = window.setTimeout(() => complete(false), Math.max(0, expiresAt - Date.now()))
    window.addEventListener('focus', resume)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    schedule(5000)
    return stop
  }, [pending])
}
