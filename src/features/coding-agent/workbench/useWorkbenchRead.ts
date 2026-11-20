import { useCallback, useEffect, useRef, useState } from 'react'

// 失焦暂停周期读取，回到窗口立即补读。切换账号、项目或会话后丢弃上一范围的响应。
export function useWorkbenchRead<T>(load: (signal: AbortSignal) => Promise<T>, interval: number, enabled = true, retainValue?: (error: unknown) => boolean) {
  const [snapshot, setSnapshot] = useState<{ load: typeof load; value?: T; error?: string }>()
  const wake = useRef<() => void>(() => { })
  const refresh = useCallback(() => wake.current(), [])
  useEffect(() => {
    if (!enabled) { setSnapshot(undefined); wake.current = () => { }; return }
    const controller = new AbortController()
    let busy = false, again = false
    async function read() {
      if (controller.signal.aborted || document.visibilityState === 'hidden') return
      if (busy) { again = true; return }
      busy = true
      try {
        const value = await load(controller.signal)
        if (!controller.signal.aborted) setSnapshot({ load, value })
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof Error ? error.message : String(error)
          setSnapshot(previous => ({ load, error: message, value: previous?.load === load && retainValue?.(error) ? previous.value : undefined }))
        }
      } finally {
        busy = false
        if (again) { again = false; void read() }
      }
    }
    wake.current = () => { void read() }
    void read()
    const timer = window.setInterval(read, interval)
    document.addEventListener('visibilitychange', read)
    window.addEventListener('focus', read)
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', read); document.removeEventListener('visibilitychange', read) }
  }, [load, interval, enabled, retainValue])
  return { ...(enabled && snapshot?.load === load ? snapshot : undefined), refresh }
}
