import { create } from '@bufbuild/protobuf'
import { ResponseSchema } from '@termous/remote-protocol'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { createHash } from 'node:crypto'
import { expect, test, vi } from 'vitest'
import { readCodingDocument } from './codingDocument'

const input = { text: '会话正文'.repeat(4000) }
const bytes = new TextEncoder().encode(JSON.stringify(input))
const hash = createHash('sha256').update(bytes).digest('hex')

test('跨块正文按字节偏移和同一摘要组装', async () => {
  let index = 0
  const request = vi.fn(async (query: {operation:{value:{offset:number;contentDigest:string}}}) => {
    const offset = query.operation.value.offset
    expect(offset).toBe(index)
    expect(query.operation.value.contentDigest).toBe(offset ? hash : '')
    const data = bytes.subarray(offset, offset + 16384)
    index += data.length
    return create(ResponseSchema, { result: {case:'coding',value:{offset,total:bytes.length,digest:hash,data}} })
  })
  expect(await readCodingDocument({request},{action:Action.HISTORY})).toEqual(input)
  expect(request.mock.calls.length).toBeGreaterThan(1)
})

test('损坏的多块写入回执不能触发写命令重放', async () => {
  const request = vi.fn(async () => create(ResponseSchema,{result:{case:'coding',value:{
    offset:0,total:bytes.length,digest:hash,data:bytes.subarray(0,16384),
  }}}))
  await expect(readCodingDocument({request},{action:Action.START})).rejects.toThrow('remote_invalid')
  expect(request).toHaveBeenCalledTimes(1)
})
