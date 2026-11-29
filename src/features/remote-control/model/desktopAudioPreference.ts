// 每个账号和被控设备只保留近期显式开启的音源，实例身份变化时默认关闭。
export function desktopAudioPreference(account: string | undefined, host: string | undefined, source: string) {
  const key = account && host ? 'termous.desktop.audio.v1.' + JSON.stringify([account, host]) : undefined
  function read(): string[] {
    if (!key) return []
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(-32) : []
    } catch { return [] }
  }
  return {
    enabled: () => read().includes(source),
    save(enabled: boolean) {
      if (!key) return
      const items = read().filter(value => value !== source)
      if (enabled) items.push(source)
      try { localStorage.setItem(key, JSON.stringify(items.slice(-32))) }
      catch { /* 当前附着继续使用用户选择，存储不可用时下次默认静音。 */ }
    },
  }
}
