import { useCallback, useEffect, useRef, useState } from 'react'
import type { HostDesktopTarget } from '#common/contracts'
import type { ElementInspection, ElementSnapshot, WorkflowElementGateway } from '#entities/desktop-workflow'
import { workflowFailure, type WorkflowFailure } from '../failure'

type PreviewScope = { lifetime: AbortController; id?: string; busy?: boolean; refresh?: boolean }
type PreviewResult = { revision: number; previewID: string; inspection: ElementInspection; snapshot?: ElementSnapshot }
export type ElementOperationRunner = (work: (id: string, signal: AbortSignal) => Promise<void>) => Promise<void>

export function useElementPreview(gateway: WorkflowElementGateway, target: HostDesktopTarget) {
  const scope = useRef<PreviewScope>(undefined)
  const revision = useRef(0)
  const [result, setResult] = useState<PreviewResult>()
  const [analysisError, setAnalysisError] = useState<WorkflowFailure>()
  const [operationError, setOperationError] = useState<WorkflowFailure>()
  const [analyzing, setAnalyzing] = useState(true)
  const [operating, setOperating] = useState(false)

  const close = useCallback(async (id: string) => {
    try {
      await gateway.close(id)
    } catch (reason) {
      console.warn('[termous:workflow] 窗口控件预览清理失败', workflowFailure(reason).code)
    }
  }, [gateway])

  const analyze = useCallback(async function analyzeCurrent(current: PreviewScope): Promise<void> {
    const { signal } = current.lifetime
    if (signal.aborted || current.busy) return
    current.busy = true
    setAnalyzing(true)
    setAnalysisError(undefined)
    setOperationError(undefined)
    const inspect = async () => {
      let id = current.id
      if (!id) {
        const attached = await gateway.open(target)
        if (signal.aborted) await close(attached.id)
        signal.throwIfAborted()
        current.id = id = attached.id
      }
      let snapshot: ElementSnapshot | undefined
      try {
        snapshot = await gateway.capture(id, signal)
      } catch {
        // 最小化等场景仍可读取控件树，无截图时省略坐标投影。
        signal.throwIfAborted()
      }
      signal.throwIfAborted()
      const inspection = await gateway.inspect(id, snapshot?.screenshotID, signal)
      signal.throwIfAborted()
      return { previewID: id, inspection, snapshot }
    }
    try {
      let observation
      try {
        observation = await inspect()
      } catch (reason) {
        if (signal.aborted || !current.id || workflowFailure(reason).code !== 'desktop_workflow_not_found') throw reason
        // 附着到期只重建一次，随后仍以新截图和对应的树成对交付。
        const previousID = current.id
        current.id = undefined
        await close(previousID)
        signal.throwIfAborted()
        observation = await inspect()
      }
      setResult({ ...observation, revision: ++revision.current })
    } catch (reason) {
      if (!signal.aborted) {
        setResult(undefined)
        setAnalysisError(workflowFailure(reason))
      }
    } finally {
      current.busy = false
      if (!signal.aborted && current.refresh) {
        current.refresh = false
        void analyzeCurrent(current)
      } else if (!signal.aborted) setAnalyzing(false)
    }
  }, [close, gateway, target])

  useEffect(() => {
    const current: PreviewScope = { lifetime: new AbortController() }
    scope.current = current
    setResult(undefined)
    setOperating(false)
    setAnalyzing(true)
    // 等待本次挂载稳定，避免 StrictMode 重放时为同一窗口建立两份预览。
    queueMicrotask(() => void analyze(current))
    return () => {
      current.lifetime.abort()
      if (current.id) void close(current.id)
    }
  }, [analyze, close])

  const reload = useCallback(() => {
    const current = scope.current
    if (!current) return
    if (current.busy) current.refresh = true
    else void analyze(current)
  }, [analyze])

  const perform: ElementOperationRunner = async work => {
    const current = scope.current
    if (!current?.id || current.busy || current.lifetime.signal.aborted) return
    const { signal } = current.lifetime
    current.busy = true
    setOperating(true)
    setOperationError(undefined)
    try {
      await work(current.id, signal)
    } catch (reason) {
      if (!signal.aborted) setOperationError(workflowFailure(reason))
    } finally {
      current.busy = false
      if (!signal.aborted) {
        setOperating(false)
        if (current.refresh) {
          current.refresh = false
          void analyze(current)
        }
      }
    }
  }

  return { result, analysisError, operationError, clearOperationError: () => setOperationError(undefined), analyzing, operating, reload, perform }
}
