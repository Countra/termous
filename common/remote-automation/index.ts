export const automationCapability = 'desktop_automation_v1'
export interface AutomationMessage { operationId: string; action: string; payload: string }
export type AutomationSend = (input: AutomationMessage) => Promise<string>

const chunkBytes = 16 * 1024
const maxImageBytes = 32 * 1024 * 1024
const maxBundleBytes = 176 * 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

function invalid(): never {
  throw Object.assign(new Error('desktop_invalid_response'), { code: 'desktop_invalid_response' })
}

function parse(payload: string) {
  // 解析异常可能携带截断的响应正文，禁止将其传入界面、日志或 IPC。
  try { return payload ? JSON.parse(payload) : null } catch { return invalid() }
}

export function encodeAutomationBytes(bytes: Uint8Array): string {
  const pieces: string[] = []
  for (let i = 0; i < bytes.length; i += chunkBytes) pieces.push(String.fromCharCode(...bytes.subarray(i, i + chunkBytes)))
  return btoa(pieces.join(''))
}

export function decodeAutomationBytes(value: string, limit = maxImageBytes): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || !value || value.length > Math.ceil(limit / 3) * 4) invalid()
  const binary = atob(value)
  if (binary.length > limit) invalid()
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export async function automationRequest<T>(send: AutomationSend, action: string, input: object, options: {
  operationId?: string; signal?: AbortSignal; progress?: (bytes: number, total: number) => void
} = {}): Promise<T> {
  const { operationId = crypto.randomUUID(), signal, progress } = options
  signal?.throwIfAborted()
  const serialized = JSON.stringify(input)
  const requestLimit = action === 'exchange.import' ? maxBundleBytes : action === 'upload' ? 12 << 20 : 1 << 20
  const responseLimit = action === 'exchange.export' ? maxBundleBytes : 48 << 20
  if (serialized.length > requestLimit) invalid()
  const bytes = encoder.encode(serialized)
  if (bytes.length > requestLimit) invalid()
  const part = async (kind: string, args: object) => {
    const payload = await send({ action: 'content.' + kind, operationId: crypto.randomUUID(), payload: JSON.stringify(args) })
    return parse(payload)
  }
  let pending: string | undefined
  try {
    if (bytes.length > chunkBytes) {
      pending = operationId
      for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
        signal?.throwIfAborted()
        const block = bytes.subarray(offset, offset + chunkBytes)
        await part('put', { id: operationId, action, offset, total: bytes.length, data: encodeAutomationBytes(block) })
        progress?.(offset + block.length, bytes.length)
      }
    }
    signal?.throwIfAborted()
    const raw = await send({ operationId, action, payload: pending ? JSON.stringify({ content_id: pending }) : serialized })
    pending = undefined
    const response = parse(raw)
    if (!response?.content_id) {
      signal?.throwIfAborted()
      return response
    }
    const { content_id: id, total } = response
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(id) || !Number.isSafeInteger(total) || total <= 0 || total > responseLimit) invalid()
    pending = id
    const content = new Uint8Array(total)
    for (let offset = 0; offset < total;) {
      signal?.throwIfAborted()
      const block = await part('get', { id, offset })
      const data = decodeAutomationBytes(block?.data, Math.min(chunkBytes, total - offset))
      if (!data.length) invalid()
      content.set(data, offset)
      offset += data.length
      progress?.(offset, total)
    }
    // 末块交付后被控端已释放内容，正常完成无需再发关闭请求。
    pending = undefined
    signal?.throwIfAborted()
    return parse(decoder.decode(content))
  } finally {
    // 清理使用独立请求，断线时由被控端按连接释放，不能覆盖原操作结果。
    if (pending) void part('close', { id: pending }).catch(() => console.warn('[termous:automation] 临时内容待回收'))
  }
}
