import { App } from 'antd'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandExecutionContext } from '#entities/command-dispatch'
import type { Session } from '#entities/session'
import { TermousApiError } from '#shared/api'
import type { CommandDispatchRuntimeContextValue } from '../runtime/commandDispatchContext'
import { dispatchOptions, environmentSessionKey, type DispatchMode } from './commandEnvironment'

export function useCommandEnvironment({ api, retireContext }: Pick<CommandDispatchRuntimeContextValue, 'api' | 'retireContext'>, targets: Session[]) {
  const { message } = App.useApp()
  const { t } = useTranslation()
  const [mode, setMode] = useState<DispatchMode>('auto')
  const [contexts, setContexts] = useState(() => new Map<string, CommandExecutionContext>())
  const live = useRef(new Map<string, CommandExecutionContext>())
  const close = useCallback((context: CommandExecutionContext) => {
    void api.closeExecutionContext(context.context_id).catch(error => {
      if (error instanceof TermousApiError && error.status === 404) return
      void message.warning(t('commandDispatch.environment.closeFailed'))
    })
  }, [api, message, t])
  const retire = useCallback((context: CommandExecutionContext) => {
    retireContext(context.context_id, () => close(context))
  }, [retireContext, close])
  const remove = useCallback((matches: (value: CommandExecutionContext, key: string) => boolean, release = close) => {
    const active = live.current
    const before = active.size
    for (const [key, value] of active) {
      if (!matches(value, key)) continue
      active.delete(key)
      release(value)
    }
    if (before !== active.size) setContexts(new Map(active))
  }, [close])
  const recheck = useCallback(() => {
    // 拒绝可能只影响批次中的一个目标。查询原上下文，不重建环境，也不重发命令。
    const pending = [...contexts.values()]
    void Promise.allSettled(pending.map(context => api.executionContext(context.context_id))).then(results => {
      const stale = new Set<CommandExecutionContext>()
      let uncertain = false
      results.forEach((result, index) => {
        const context = pending[index]!
        if (result.status === 'rejected') {
          if (result.reason instanceof TermousApiError && [404, 409].includes(result.reason.status)) stale.add(context)
          else uncertain = true
          return
        }
        const current = result.value
        if (current.context_id !== context.context_id || current.session_id !== context.session_id
          || current.preset_id !== context.preset_id || current.revision !== context.revision) stale.add(context)
      })
      remove(value => stale.has(value))
      if (uncertain) void message.warning(t('commandDispatch.environment.checkFailed'))
    })
  }, [api, contexts, message, remove, t])
  useEffect(() => {
    const keys = new Set(targets.map(environmentSessionKey))
    remove((_value, key) => !keys.has(key), retire)
  }, [targets, remove, retire])
  // 仅核对发起时仍在使用的版本。列表重排和输入更新不能取消核验，迟到结果也不能移除后来应用的环境。
  const verifyPresets = useEffectEvent(async (signal: AbortSignal) => {
    const linked = targets.flatMap(target => {
      const context = contexts.get(environmentSessionKey(target))
      return context?.preset_id && target.ssh_profile_id ? [{ profile: target.ssh_profile_id, context }] : []
    })
    if (!linked.length) return
    try {
      const catalog = await api.environmentCatalog([...new Set(linked.map(item => item.profile))], { signal })
      if (signal.aborted) return
      const list = [...catalog.presets, ...catalog.templates.flatMap(item => item.bindings)]
      const revisions = new Map(list.filter(item => !item.route_changed).map(item => [item.id, item.revision]))
      const stale = new Set(linked.filter(item => revisions.get(item.context.preset_id!) !== item.context.revision)
        .map(item => item.context))
      if ([...live.current.values()].some(value => stale.has(value))) {
        remove(value => stale.has(value), retire)
        void message.warning(t('commandDispatch.environment.changed'))
      }
    } catch (error) {
      if (!signal.aborted && !(error instanceof TermousApiError && error.status === 404)) {
        void message.warning(t('commandDispatch.environment.checkFailed'))
      }
    }
  })
  const hasPresets = [...contexts.values()].some(context => !!context.preset_id)
  useEffect(() => {
    if (!hasPresets) return
    let controller: AbortController | undefined
    function refresh() {
      controller?.abort()
      controller = new AbortController()
      void verifyPresets(controller.signal)
    }
    const unsubscribe = api.subscribeEnvironmentChanges?.(refresh)
    window.addEventListener('focus', refresh)
    return () => {
      unsubscribe?.()
      controller?.abort()
      window.removeEventListener('focus', refresh)
    }
  }, [api, hasPresets])
  // 更换网关或卸载命令台时释放窗口中的快照，语言切换不改变所有权。
  const cleanup = useRef(retire)
  useEffect(() => { cleanup.current = retire }, [retire])
  useEffect(() => {
    const active = live.current
    setContexts(new Map())
    return () => {
      for (const context of active.values()) cleanup.current(context)
      active.clear()
    }
  }, [api])

  return {
    mode,
    contexts,
    options: dispatchOptions(mode, targets, contexts),
    setDefault(next: Exclude<DispatchMode, 'configured'>) {
      remove(() => true, retire)
      setMode(next)
    },
    setContexts(bindings: { target: Session; context: CommandExecutionContext }[]) {
      for (const { target, context } of bindings) {
        const key = environmentSessionKey(target)
        const previous = live.current.get(key)
        if (previous && previous.context_id !== context.context_id) retire(previous)
        live.current.set(key, context)
      }
      setContexts(new Map(live.current))
      setMode('configured')
    },
    clearPreset(id: string, revision: number) { remove(value => value.preset_id === id && (value.revision ?? 0) <= revision) },
    closeSelected(context: CommandExecutionContext) { remove(value => value === context) },
    recheck,
    close,
  }
}
