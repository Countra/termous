import { expect, it, vi } from 'vitest'
import type { RemoteClient } from '#entities/remote-control'
import { readNote } from './remoteNotes'
import { legacyNoteBody } from './legacyNoteBody'

it('旧命令的标题转义、动态围栏和尾随换行在转换后保留', () => {
  const body = legacyNoteBody('Existing', [{label: '[SSH] #1', text: 'echo one\r\n```\r\n'}])
  expect(body).toBe('### \\[SSH\\] \\#1\n\n~~~shell\necho one\n```\n\n~~~\n\nExisting')
  expect(() => legacyNoteBody('', [{label:'bad\nlabel', text:'date'}])).toThrow()
})

it('只接收同一文档的连续分片，检查已有正文时复用相同版本', async () => {
  const body = '笔记正文'.repeat(2700)
  const data = new TextEncoder().encode(JSON.stringify({ id: 'n1', title: '笔记', body }))
  const version = '1'.repeat(64)
  let changed = false
  const request = vi.fn(async ({ operation }) => {
    const { offset, version: expected } = operation.value.action.value
    expect(expected).toBe(offset === 0 ? '' : version)
    return { result: { case:'notes', value:{ result:{ case:'chunk',value:{
      offset, total:data.length,version:changed && offset ? '2'.repeat(64) : version,
      data:data.subarray(offset,offset+16384),
    } } } } }
  })
  const client={request} as unknown as RemoteClient
  const signal=new AbortController().signal
  const result=await readNote(client,'n1',signal)
  expect(result.body).toBe(body)
  request.mockClear()
  expect(await readNote(client,'n1',signal,result)).toBe(result)
  expect(request).toHaveBeenCalledTimes(1)
  changed=true
  await expect(readNote(client,'n1',signal)).rejects.toThrow()
})
