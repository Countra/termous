export const codingAgentFileReferenceChannel = 'coding-agent:open-file-reference'

export type CodingAgentFileReferenceAction = 'open' | 'directory' | 'folder'
export type CodingAgentFileReferenceResult = { ok: true } | {
  ok: false
  error: 'invalid' | 'missing' | 'unsupported' | 'failed'
}

const drivePath = /^[a-z]:[\\/]/i
const locationSuffix = /(?:#L\d+(?:C\d+)?(?:-L\d+(?:C\d+)?)?|:\d+(?::\d+)?(?:[-–]\d+(?::\d+)?)?)$/i

export function localFilePathStyle(path: string): 'win32' | 'posix' | undefined {
  if (!path || path.length > 32_768 || /^[\\/]{2}/.test(path)) return
  if (Array.from(path).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return
  if (drivePath.test(path)) {
    const segments = path.slice(3).split(/[\\/]/)
    if (segments.some(segment => /[<>:"|?*]/.test(segment)
      || (segment !== '.' && segment !== '..' && /[ .]$/.test(segment))
      || /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(segment))) return
    return 'win32'
  }
  if (path.startsWith('/') && !path.includes('\\') && !/^\/[a-z]:/i.test(path)) return 'posix'
}

export function resolveCodingAgentFileReference(href: string, directory?: string): string | undefined {
  // 只接受本机 file URL，先剥离定位后缀再解码，保留文件名中已编码的字符。
  if (href.length > 32_768 || href.includes('?')) return
  const fileURL = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(href)
  let path = (fileURL?.[1] ?? href).replace(locationSuffix, '')
  if (!fileURL && !/^\/?[a-z]:[\\/]/i.test(path) && /^[a-z][\w+.-]*:/i.test(path)) return
  if (path.includes('#') || (fileURL && (path.includes('\\') || /%2f|%5c/i.test(path)))) return
  if (path.includes('%')) {
    try { path = decodeURIComponent(path) } catch { if (fileURL) return }
  }
  if (/^\/[a-z]:[\\/]/i.test(path)) path = path.slice(1)
  let style = localFilePathStyle(path)
  if (!style) {
    // 相对引用只使用会话自身的工作目录，单独的页面锚点、协议和目录链接不参与解析。
    if (fileURL || /^[~\\/]|[:?]/.test(path) || !path || /[\\/]$/.test(path) || !directory) return
    style = localFilePathStyle(directory)
    if (!style || (!/[\\/]/.test(path) && !/\.|^(?:Makefile|Dockerfile|LICENSE|README)$/i.test(path))) return
    path = `${directory.replace(/[\\/]+$/, '')}/${path}`
    if (localFilePathStyle(path) !== style) return
  }
  const separator = style === 'win32' ? '\\' : '/'
  const root = style === 'win32' ? `${path.slice(0, 2)}\\` : '/'
  const parts = path.slice(root.length).split(style === 'win32' ? /[\\/]/ : '/')
  const last = parts[parts.length - 1]
  if (!last || last === '.' || last === '..') return
  // 保留路径段，避免规范化时改变经过符号链接的相对定位。
  return `${root}${parts.join(separator)}`
}
