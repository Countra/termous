import { localFilePathStyle } from '#common/coding-agent'

// 仅用于比较，显示、保存和提交始终使用原路径，保留 POSIX 路径的大小写。
export function directoryKey(path: string) {
  const windows = localFilePathStyle(path) === 'win32' || path.startsWith('\\\\')
  return (windows ? path.replace(/\\/g, '/').toLowerCase() : path).replace(/\/+$/, '')
}

export function uniqueDirectories(paths: string[], exclude: string[] = []) {
  const seen = new Set(exclude.filter(path => path.trim()).map(directoryKey))
  return paths.filter(path => {
    if (!path.trim()) return false
    const key = directoryKey(path)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
