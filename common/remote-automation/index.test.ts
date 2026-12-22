import assert from 'node:assert/strict'
import test from 'node:test'
import { automationRequest, type AutomationMessage } from './index.ts'

test('远控流程大对象按字节分片，跨越中文边界仍保持原请求且正常交付后无需重复关闭', async () => {
  const request = { text: '汉字'.repeat(5000) }
  const reply = Buffer.from(JSON.stringify(request))
  const received: Buffer[] = []
  const closed: string[] = []
  const ids = new Set<string>()
  const send = async ({ action, operationId, payload }: AutomationMessage) => {
    assert(!ids.has(operationId)); ids.add(operationId)
    const value = JSON.parse(payload)
    if (action === 'content.put') {
      assert.equal(value.id, 'save-request')
      assert.equal(value.action, 'save')
      assert.equal(value.offset, received.length * 16384)
      assert.equal(value.total, reply.length)
      received.push(Buffer.from(value.data, 'base64'))
      return '{}'
    }
    if (action === 'save') {
      assert.equal(operationId, 'save-request')
      assert.deepEqual(value, { content_id: operationId })
      assert.deepEqual(Buffer.concat(received), reply)
      return JSON.stringify({ content_id: 'result', total: reply.length })
    }
    if (action === 'content.close') {
      closed.push(value.id)
      return '{}'
    }
    assert.equal(action, 'content.get')
    assert.equal(value.id, 'result')
    const part = reply.subarray(value.offset, value.offset + 16384)
    return JSON.stringify({ data: part.toString('base64') })
  }
  assert.deepEqual(await automationRequest(send, 'save', request, { operationId: 'save-request' }), request)
  assert.deepEqual(closed, [])
})

test('限制普通请求的实际字节数并避免解析错误暴露响应内容', async () => {
  let sent = 0
  const send = async () => { sent++; return 'sensitive text' }
  await assert.rejects(automationRequest(send, 'save', { input: '好'.repeat(350000) }), /desktop_invalid_response/)
  assert.equal(sent, 0)
  await assert.rejects(automationRequest(send, 'run', {}), { message: 'desktop_invalid_response' })
})

test('远控流程中途取消不发送写请求，拒绝超长与空响应分片', async () => {
  const abort = new AbortController()
  const calls: string[] = []
  await assert.rejects(automationRequest(async ({ action }) => {
    calls.push(action)
    abort.abort()
    return '{}'
  }, 'upload', { data: 'a'.repeat(17000) }, { signal: abort.signal }), { name: 'AbortError' })
  assert.deepEqual(calls, ['content.put', 'content.close'])
  for (const data of ['', 'YWJj']) {
    await assert.rejects(automationRequest(async ({ action }) => action === 'asset'
      ? JSON.stringify({ content_id: 'response', total: 2 }) : JSON.stringify({ data }), 'asset', { id: 'asset' }), /desktop_invalid_response/)
  }
})
