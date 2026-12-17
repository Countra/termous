// 新版本只记录显式静音的音源。旧版本保存的是开启记录。
export function desktopAudioPreference(account: string | undefined, host: string | undefined, source: string) {
  const key = account && host ? 'termous.desktop.audio.v2.' + JSON.stringify([account, host]) : undefined
  let unsavedChoice: boolean | undefined
  function readMuted(): string[] | undefined {
    if (!key) return undefined
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : undefined
    } catch { return undefined }
  }
  return {
    enabled() {
      if (unsavedChoice !== undefined) return unsavedChoice
      const muted = readMuted()
      return muted !== undefined && !muted.includes(source)
    },
    save(enabled: boolean) {
      // 写入失败时，当前观看仍按用户最近一次选择恢复播放。
      unsavedChoice = enabled
      if (!key) return
      const muted = (readMuted() ?? []).filter(value => value !== source)
      if (!enabled) muted.push(source)
      try {
        if (muted.length) localStorage.setItem(key, JSON.stringify(muted))
        else localStorage.removeItem(key)
        unsavedChoice = undefined
      } catch { /* 本次观看继续使用内存中的选择。 */ }
    },
  }
}
