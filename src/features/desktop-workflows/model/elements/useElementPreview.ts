import { useCallback, useEffect, useRef, useState } from 'react'
import type { HostDesktopTarget } from '#common/contracts'
import type { ElementInspection, ElementSnapshot, WorkflowElementGateway } from '#entities/desktop-workflow'
import { workflowFailure, type WorkflowFailure } from '../failure'

type PreviewScope = {
  lifetime: AbortController; id?: string; hasResult?: boolean; busy?: boolean; refresh?: boolean; lastRefresh?: number
  invalidated?: boolean
}
type PreviewResult = { revision: number; previewID: string; inspection?: ElementInspection; snapshot?: ElementSnapshot }
const screenshotOnlyFailures = new Set([
  'desktop_element_sdk_unavailable', 'desktop_element_window_unverified', 'desktop_element_permission_required',
  'desktop_capability_unsupported',
])
export type ElementOperationRunner = (work: (id: string, signal: AbortSignal) => Promise<void | { refresh: boolean }>) => Promise<void>

export function useElementPreview(gateway: WorkflowElementGateway, target: HostDesktopTarget, { autoAnalyze = true, refresh }: {
  autoAnalyze?: boolean; refresh?: number
} = {}) {
  const scope = useRef<PreviewScope>(undefined)
  const revision = useRef(0)
  const [previewID, setPreviewID] = useState<string>()
  const [result, setResult] = useState<PreviewResult>()
  const [analysisError, setAnalysisError] = useState<WorkflowFailure>()
  const [operationError, setOperationError] = useState<WorkflowFailure>()
  const [analyzing, setAnalyzing] = useState(false)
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
    let captured: { previewID: string; snapshot: ElementSnapshot } | undefined
    const inspect = async () => {
      captured = undefined
      let id = current.id
      if (id && current.invalidated) {
        // 下次分析前释放失效附着，期间仍可用原 ID 查询已派发动作的回执。
        current.id = undefined
        current.invalidated = false
        setPreviewID(undefined)
        await close(id)
        signal.throwIfAborted()
        id = undefined
      }
      if (!id) {
        const attached = await gateway.open(target)
        if (signal.aborted) await close(attached.id)
        signal.throwIfAborted()
        current.id = id = attached.id
        setPreviewID(id)
      }
      let snapshot: ElementSnapshot | undefined
      try {
        snapshot = await gateway.capture(id, signal)
      } catch {
        // 最小化等场景仍可读取控件树，无截图时省略坐标投影。
        signal.throwIfAborted()
      }
      signal.throwIfAborted()
      if (snapshot) captured = { previewID: id, snapshot }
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
        setPreviewID(undefined)
        await close(previousID)
        signal.throwIfAborted()
        observation = await inspect()
      }
      current.hasResult = true
      setResult({ ...observation, revision: ++revision.current })
    } catch (reason) {
      if (!signal.aborted) {
        const failure = workflowFailure(reason)
        current.hasResult = false
        if (failure.code === 'desktop_generation_stale' && current.id) {
          current.invalidated = true
          current.refresh = false
        }
        // 语义能力不可用时保留本次已授权的截图，失效附着或撤权则丢弃结果。
        setResult(captured && failure.code && screenshotOnlyFailures.has(failure.code)
          ? { ...captured, revision: ++revision.current } : undefined)
        setAnalysisError(failure)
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
    setPreviewID(undefined)
    setResult(undefined)
    setAnalysisError(undefined)
    setOperationError(undefined)
    setOperating(false)
    setAnalyzing(false)
    return () => {
      current.lifetime.abort()
      if (current.id) void close(current.id)
    }
  }, [analyze, close])

  useEffect(() => {
    const current = scope.current
    if (!current) return
    const changed = current.lastRefresh !== refresh
    current.lastRefresh = refresh
    if (!autoAnalyze) {
      current.refresh = false
      return
    }
    if (current.hasResult && !changed) return
    let canceled = false
    // 等待本次选择稳定，避免 StrictMode 重放或连续切换步骤时启动过时的分析。
    queueMicrotask(() => {
      if (canceled || current.lifetime.signal.aborted) return
      if (changed && current.busy) current.refresh = true
      else if (changed || !current.hasResult) void analyze(current)
    })
    return () => { canceled = true }
  }, [analyze, autoAnalyze, refresh])

  const reload = useCallback(() => {
    const current = scope.current
    if (current) void analyze(current)
  }, [analyze])

  const perform: ElementOperationRunner = async work => {
    const current = scope.current
    if (!current?.id || current.busy || current.lifetime.signal.aborted) return
    const { signal } = current.lifetime
    current.busy = true
    setOperating(true)
    setOperationError(undefined)
    try {
      const outcome = await work(current.id, signal)
      if (outcome?.refresh) current.refresh = true
    } catch (reason) {
      if (!signal.aborted) setOperationError(workflowFailure(reason))
    } finally {
      current.busy = false
      if (!signal.aborted) {
        setOperating(false)
        if (current.refresh) {
          current.refresh = false
          await analyze(current)
        }
      }
    }
  }

  return {
    previewID, result, analysisError, operationError, clearOperationError: () => setOperationError(undefined),
    analyzing: analyzing || autoAnalyze && !result && !analysisError, operating, reload, perform,
  }
}
