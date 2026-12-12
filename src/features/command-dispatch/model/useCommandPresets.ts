import { App } from 'antd'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandEnvironmentPreset } from '#entities/command-dispatch'
import { useCommandDispatchRuntime } from '../runtime/commandDispatchContext'

function lastUsed(profile: string) {
  try { return localStorage.getItem('termous.commands.recent.v1.' + profile) }
  catch { return null }
}

// 同一个目标从快捷菜单进入管理弹窗时复用摘要。切换会话后不展示上一份列表。
export function useCommandPresets(profile?: string) {
  const { api } = useCommandDispatchRuntime()
  const { message } = App.useApp()
  const { t } = useTranslation()
  const [reload, setReload] = useState(0)
  const [data, setData] = useState<{
    profile: string
    items: CommandEnvironmentPreset[]
    failed: boolean
    recent: string | null
  }>()

  useEffect(() => {
    setData(undefined)
    if (profile) return api.subscribeEnvironmentChanges?.(() => setReload(value => value + 1))
  }, [api, profile])

  useEffect(() => {
    if (!profile) return
    const controller = new AbortController()
    const { signal } = controller
    void api.listEnvironmentPresets(profile, { signal }).then(({ items }) => {
      if (signal.aborted) return
      const recent = lastUsed(profile)
      const entries = [...items].sort((a, b) => Number(b.id === recent) - Number(a.id === recent))
      setData({ profile, items: entries, failed: false, recent })
    }).catch(() => {
      if (!signal.aborted) setData(previous => previous?.profile === profile
        ? { ...previous, failed: true } : { profile, items: [], failed: true, recent: null })
    })
    return () => controller.abort()
  }, [api, profile, reload])

  function remember(id: string, forProfile = profile) {
    if (!forProfile) return
    const key = 'termous.commands.recent.v1.' + forProfile
    try {
      if (id) localStorage.setItem(key, id)
      else localStorage.removeItem(key)
    } catch { void message.warning(t('commandDispatch.environment.rememberFailed')) }
  }

  const current = data?.profile === profile ? data : undefined
  return {
    items: current?.items ?? [],
    recent: current?.recent,
    loading: !!profile && !current,
    failed: current?.failed,
    retry: () => setReload(value => value + 1),
    remember,
    save(item: CommandEnvironmentPreset) {
      setData(previous => previous && previous.profile === item.ssh_profile_id
        ? { ...previous, items: [item, ...previous.items.filter(value => value.id !== item.id)] } : previous)
    },
    remove(id: string) {
      if (current?.recent === id) remember('')
      setData(previous => previous && previous.profile === profile
        ? { ...previous, items: previous.items.filter(value => value.id !== id) } : previous)
    },
  }
}

export type CommandPresets = ReturnType<typeof useCommandPresets>
