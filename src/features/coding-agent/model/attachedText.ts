import type { CodingAgentAttachedText } from '#common/coding-agent'

const fileLimit = 12 * 1024
export const attachedTextTotalLimit = 32 * 1024
const textExtension = /\.(?:txt|log|md|markdown|rst|csv|tsv|jsonl?|ya?ml|toml|xml|ini|conf|cfg|sql|py|rs|go|tsx?|jsx?|html?|css|scss|sh|ps1|java|kt|swift|c|cpp|h|hpp|cs)$/i
const textMIME = /^(?:text\/|application\/(?:json|xml|yaml)$)/i
const encoder = new TextEncoder()
const excerptGap = '\n[... middle of file omitted ...]\n'

export const attachedTextBytes = (text: CodingAgentAttachedText) => encoder.encode(text.content).byteLength

export async function readCodingAgentAttachedText(file: File, remainingBytes: number): Promise<CodingAgentAttachedText | undefined> {
  const limit = Math.min(fileLimit, remainingBytes)
  if (limit <= 0 || (!textMIME.test(file.type) && !textExtension.test(file.name))) return undefined

  const probe = file.slice(0, limit)
  const bytes = new Uint8Array(await probe.arrayBuffer())
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  const decoder = new TextDecoder(encoding, { fatal: true })
  let content: string
  try {
    // 只解码完整字符，避免截取边界切断 UTF-8 字符或 UTF-16 代理对。
    content = decoder.decode(bytes, { stream: file.size > probe.size })
  } catch {
    return undefined
  }
  if (hasBinaryControls(content)) return undefined

  const result = encoder.encodeInto(content, new Uint8Array(limit))
  if (!result.read && file.size > 0) return undefined
  if (file.size > probe.size && limit >= 1024) {
    const excerpt = await readFileEdges(file, encoding, content, limit)
    if (excerpt !== undefined) return { content: excerpt, truncated: true }
  }
  return { content: content.slice(0, result.read), truncated: file.size > probe.size || result.read < content.length }
}

async function readFileEdges(file: File, encoding: string, content: string, limit: number) {
  const tailBudget = Math.floor(limit / 3)
  const headBudget = limit - tailBudget - excerptGap.length
  const start = file.size - tailBudget
  const alignedStart = encoding === 'utf-8' ? start : start + start % 2

  try {
    const bytes = new Uint8Array(await file.slice(alignedStart).arrayBuffer())
    let skip = 0
    if (encoding === 'utf-8') {
      while (skip < Math.min(3, bytes.length) && (bytes[skip] & 0xc0) === 0x80) skip++
    } else if (bytes.length >= 2) {
      const first = new DataView(bytes.buffer).getUint16(0, encoding === 'utf-16le')
      if (first >= 0xdc00 && first <= 0xdfff) skip = 2
    }
    const tail = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes.subarray(skip))
    if (!tail || hasBinaryControls(tail) || encoder.encode(tail).byteLength > tailBudget) return undefined
    const head = encoder.encodeInto(content, new Uint8Array(headBudget))
    return content.slice(0, head.read) + excerptGap + tail
  } catch {
    return undefined
  }
}

function hasBinaryControls(text: string) {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code < 9 || (code > 13 && code < 32)) return true
  }
  return false
}
