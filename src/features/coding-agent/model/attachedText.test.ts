import assert from 'node:assert/strict'
import test from 'node:test'
import { readCodingAgentAttachedText } from './attachedText.ts'

test('读取 UTF-8 日志并按字节截取完整字符', async () => {
  const file = new File(['日志\n错误 3'], 'startup.txt', { type: 'text/plain' })
  assert.deepEqual(await readCodingAgentAttachedText(file, 1024), { content: '日志\n错误 3', truncated: false })
  assert.deepEqual(await readCodingAgentAttachedText(file, 4), { content: '日', truncated: true })
})

test('保留 UTF-16 BOM 文本与空文件，其他格式留作路径引用', async () => {
  const log = new File([new Uint8Array([0xff, 0xfe, 0x41, 0, 0x0a, 0])], 'boot.log')
  assert.deepEqual(await readCodingAgentAttachedText(log, 1024), { content: 'A\n', truncated: false })
  assert.deepEqual(await readCodingAgentAttachedText(new File([], 'empty.log'), 1024), { content: '', truncated: false })
  assert.equal(await readCodingAgentAttachedText(new File(['%PDF'], 'doc.pdf'), 1024), undefined)
  assert.equal(await readCodingAgentAttachedText(new File(['bad\u0000data'], 'broken.txt'), 1024), undefined)
})

test('大日志在字节预算内保留开头和最后的错误', async () => {
  const file = new File(['Boot started.\n', '工作记录\n'.repeat(300), 'File open failed: error 3.'], 'startup.log')
  const excerpt = await readCodingAgentAttachedText(file, 1024)
  assert.equal(excerpt?.truncated, true)
  assert.match(excerpt?.content ?? '', /^Boot started\./)
  assert.match(excerpt?.content ?? '', /middle of file omitted/)
  assert.match(excerpt?.content ?? '', /File open failed: error 3\.$/)
  assert.ok(new TextEncoder().encode(excerpt?.content ?? '').length <= 1024)
})
