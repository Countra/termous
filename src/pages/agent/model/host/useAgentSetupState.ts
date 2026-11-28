import {
  type AgentModel,
  type AgentModelProvider,
  type AgentReadiness,
  type AgentReasoningLevel
} from '#entities/agent'
import { loadAgentModelCatalog } from '#features/agent-setup'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { notifyError } from './agentHostHelpers.ts'
import { useIntegrationPreparation } from './useIntegrationPreparation.ts'

interface Context {
  setupGateway: Pick<import('#features/agent-setup').AgentSetupGateway, "readiness" | "modelProviders" | "models"> & Partial<Pick<import('#features/agent-setup').AgentSetupGateway, "setup" | "subscribeChanges">>
  controller: import('#features/agent-runtime').AgentWorkspaceController
  remote: boolean
  notificationRef: React.RefObject<import('../surface/agentFeedback.ts').AgentFeedback['notification']>
  tRef: React.RefObject<import('i18next').TFunction<"translation", undefined>>
  enabled: boolean
  active: boolean
  guided?: boolean
}

export function useAgentSetupState({ setupGateway, controller, remote, notificationRef, tRef, enabled, active, guided = false }: Context) {
  const preparationError = useCallback(() => notifyError(notificationRef.current, tRef.current), [notificationRef, tRef])
  // 向导导航只暂停新准备，保留已取得的所有权；退出后恢复正常离页清理。
  useIntegrationPreparation(controller, enabled && (active || guided) && !remote, preparationError, guided)
  const [readiness, setReadiness] = useState<AgentReadiness | null>(null)

  const [providers, setProviders] = useState<AgentModelProvider[]>([])

  const [models, setModels] = useState<AgentModel[]>([])

  const [setupLoading, setSetupLoading] = useState(true)

  // 只保存新会话的显式选择；未选择时由界面投影跟随最新默认模型。
  const [draftModelId, setDraftModelId] = useState<string>()

  const [draftReasoningLevel, setDraftReasoningLevel] = useState<AgentReasoningLevel>()

  const [activeSetupReadyEpoch, setActiveSetupReadyEpoch] = useState(0)

  const [activeSetupFailedEpoch, setActiveSetupFailedEpoch] = useState(0)

  const setupLoadRequestRef = useRef(0)

  const activeSetupEpochRef = useRef(0)

  const activeSetupReadyEpochRef = useRef(0)

  const activeSetupAbortRef = useRef<AbortController | null>(null)

  const setupReadAbortRef = useRef<AbortController | null>(null)

  const acceptSetupSnapshot = useCallback((
    nextReadiness: AgentReadiness,
    nextProviders: AgentModelProvider[],
    nextModels: AgentModel[],
  ) => {
    setReadiness(nextReadiness)
    setProviders(nextProviders)
    setModels(nextModels)
    setDraftModelId((current) => (
      current && nextModels.some((model) => model.id === current)
        ? current
        : undefined
    ))
  }, [])

  const loadSetup = useCallback(async (
    signal?: AbortSignal,
    shouldAccept: () => boolean = () => true,
  ) => {
    const request = setupLoadRequestRef.current + 1
    setupLoadRequestRef.current = request
    setSetupLoading(true)
    try {
      const [nextReadiness, catalog] = await Promise.all([
        setupGateway.readiness(signal),
        loadAgentModelCatalog(setupGateway, signal),
      ])
      signal?.throwIfAborted()
      if (setupLoadRequestRef.current !== request || !shouldAccept()) return false
      acceptSetupSnapshot(nextReadiness, catalog.providers, catalog.models)
      const selectedSessionId = controller.getSnapshot().selected_session_id
      if (selectedSessionId) {
        try {
          await Promise.all([
            controller.reloadContext(selectedSessionId),
            controller.reloadUsage(selectedSessionId),
          ])
        } catch {
          if (!signal?.aborted && !remote) notifyError(notificationRef.current, tRef.current)
        }
      }
      signal?.throwIfAborted()
      return setupLoadRequestRef.current === request && shouldAccept()
    } catch {
      if (setupLoadRequestRef.current === request && shouldAccept() && !signal?.aborted && !remote) notifyError(notificationRef.current, tRef.current)
      return false
    } finally {
      if (setupLoadRequestRef.current === request) setSetupLoading(false)
    }
  }, [acceptSetupSnapshot, controller, setupGateway, remote, notificationRef, tRef])

  const markActiveSetupReady = useCallback((epoch: number) => {
    if (epoch <= 0 || activeSetupEpochRef.current !== epoch) return
    activeSetupReadyEpochRef.current = epoch
    setActiveSetupReadyEpoch(epoch)
    setActiveSetupFailedEpoch(0)
  }, [])

  const captureSetupValidity = useCallback(() => {
    const epoch = activeSetupEpochRef.current
    const request = setupLoadRequestRef.current
    // 同一次激活期间也可能手动刷新；回执必须同时匹配生命周期和读取代次。
    return () => epoch > 0
      && activeSetupEpochRef.current === epoch
      && activeSetupReadyEpochRef.current === epoch
      && setupLoadRequestRef.current === request
  }, [])

  const hydrateActiveSetup = useCallback((epoch: number) => {
    activeSetupAbortRef.current?.abort()
    const controller = new AbortController()
    activeSetupAbortRef.current = controller
    setupReadAbortRef.current = controller
    activeSetupReadyEpochRef.current = 0
    setActiveSetupReadyEpoch(0)
    setActiveSetupFailedEpoch(0)
    return loadSetup(
      controller.signal,
      () => activeSetupEpochRef.current === epoch,
    ).then((accepted) => {
      if (controller.signal.aborted || activeSetupEpochRef.current !== epoch) return false
      if (accepted) markActiveSetupReady(epoch)
      else setActiveSetupFailedEpoch(epoch)
      return accepted
    })
  }, [loadSetup, markActiveSetupReady])

  useLayoutEffect(() => {
    if (!enabled || !active) return
    let epoch = activeSetupEpochRef.current + 1
    activeSetupEpochRef.current = epoch
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      timer = undefined
      if (disposed) return
      void hydrateActiveSetup(epoch)
    }
    const unsubscribe = setupGateway.subscribeChanges?.(() => {
      if (disposed) return
      epoch = activeSetupEpochRef.current + 1
      activeSetupEpochRef.current = epoch
      // 合并连续失效通知，并先取消旧读取，避免旧目录在新配置保存后回写。
      // 准备操作自行处理原始回执；这里只立即取消读取，避免失效通知吞掉写入错误。
      setupReadAbortRef.current?.abort()
      activeSetupReadyEpochRef.current = 0
      setActiveSetupReadyEpoch(0)
      if (timer === undefined) timer = setTimeout(refresh, 0)
    })
    refresh()
    return () => {
      disposed = true
      clearTimeout(timer)
      unsubscribe?.()
      if (activeSetupEpochRef.current !== epoch) return
      activeSetupAbortRef.current?.abort()
      activeSetupAbortRef.current = null
      setupReadAbortRef.current = null
      activeSetupReadyEpochRef.current = 0
    }
  }, [active, enabled, hydrateActiveSetup, setupGateway])

  const activeSetupReady = active
    && activeSetupEpochRef.current > 0
    && activeSetupReadyEpoch === activeSetupEpochRef.current
    && activeSetupReadyEpochRef.current === activeSetupEpochRef.current

  const activeSetupFailed = active
    && activeSetupFailedEpoch > 0
    && activeSetupFailedEpoch === activeSetupEpochRef.current

  return { readiness, setReadiness, providers, models, setupLoading, draftModelId, setDraftModelId, draftReasoningLevel, setDraftReasoningLevel, activeSetupEpochRef, activeSetupAbortRef, acceptSetupSnapshot, markActiveSetupReady, captureSetupValidity, hydrateActiveSetup, activeSetupReady, activeSetupFailed }
}
