import assert from 'node:assert/strict'
import test from 'node:test'
import { TerminalInput } from './terminalInput.ts'

test('程序填入报告实际入队，队满保留已排队字节，冻结和退出时拒绝', () => {
  const sent: number[] = []
  const writer = new TerminalInput(async bytes => {sent.push(bytes.length)}, () => {})
  assert.equal(writer.tryPush(Uint8Array.of(1)), false)
  writer.update(1n, 0n, true)
  assert.equal(writer.tryPush(Uint8Array.of(1)), true)
  assert.equal(writer.tryPush(new Uint8Array(16384)), true)
  assert.equal(writer.tryPush(Uint8Array.of(2)), 'queue_full')
  writer.acknowledge(1n, 1n)
  assert.deepEqual(sent, [1, 16384])
  writer.freeze()
  assert.equal(writer.tryPush(Uint8Array.of(3)), false)
  writer.dispose()
  assert.equal(writer.tryPush(Uint8Array.of(4)), false)
})

test('输入确认后才继续发送，旧代次不能确认新输入', async () => {
  const sent: { data: number[]; generation: bigint; sequence: bigint }[] = []
  const input = new TerminalInput(async (data, generation, sequence) => { sent.push({ data: [...data], generation, sequence }) }, () => undefined)
  input.update(3n, 0n, true)
  input.push(Uint8Array.of(1)); input.push(Uint8Array.of(2))
  assert.equal(sent.length, 1)
  input.acknowledge(2n, 1n)
  assert.equal(sent.length, 1)
  input.acknowledge(3n, 1n)
  assert.deepEqual(sent.map(value => value.sequence), [1n, 2n])
  input.dispose()
})

test('片段只占一个有序输入帧，等待同代次主机回执才告知成功', async () => {
  const writes: Array<{ data: number[]; sequence: bigint; action?: string }> = []
  const writer = new TerminalInput(async (data, _, sequence, action) => { writes.push({ data: [...data], sequence, action }) }, () => {})
  writer.update(3n, 0n, true)
  writer.push(Uint8Array.of(1))
  assert.deepEqual(await writer.pushSnippet(Uint8Array.of(2), 'execute'), { status: 'busy' })
  writer.acknowledge(3n, 1n)

  const sending = writer.pushSnippet(Uint8Array.of(2), 'execute')
  writer.push(Uint8Array.of(3))
  assert.equal(writes.length, 2)
  writer.acknowledge(2n, 2n)
  assert.equal(writes.length, 2)
  writer.acknowledge(3n, 2n)
  assert.deepEqual(await sending, { status: 'sent' })
  assert.deepEqual(writes, [
    { data: [1], sequence: 1n, action: undefined },
    { data: [2], sequence: 2n, action: 'execute' },
    { data: [3], sequence: 3n, action: undefined },
  ])
  writer.dispose()
})

test('安全前置条件被拒绝后可继续键入，确认丢失时保留序号且不重放片段', async () => {
  const writes: Array<[number, bigint]> = []
  const writer = new TerminalInput(async (data, _, sequence) => { writes.push([data[0]!, sequence]) }, () => {})
  writer.update(5n, 3n, true)
  const rejected = writer.pushSnippet(Uint8Array.of(1), 'paste')
  assert.equal(writer.rejectSnippet(4n, 3n, 'pasteUnavailable'), false)
  assert.equal(writer.rejectSnippet(5n, 3n, 'pasteUnavailable'), true)
  assert.deepEqual(await rejected, { status: 'pasteUnavailable' })

  const unconfirmed = writer.pushSnippet(Uint8Array.of(2), 'insert')
  writer.freeze()
  assert.deepEqual(await unconfirmed, { status: 'unconfirmed', generation: 5n, sequence: 4n })
  writer.update(5n, 4n, true)
  writer.push(Uint8Array.of(3))
  assert.deepEqual(writes, [[1, 4n], [2, 4n], [3, 5n]])
  writer.dispose()
})

test('结果不明的输入不重放，重读确认后丢弃旧队列', () => {
  const sent: number[] = []
  const input = new TerminalInput(async data => { sent.push(...data) }, () => undefined)
  input.update(1n, 0n, true)
  input.push(Uint8Array.of(1)); input.push(Uint8Array.of(2))
  input.freeze()
  input.update(1n, 0n, true)
  input.push(Uint8Array.of(3))
  assert.deepEqual(sent, [1])
  input.update(1n, 1n, true)
  input.push(Uint8Array.of(4))
  assert.deepEqual(sent, [1, 4])
  input.dispose()
})

test('普通状态回执保留尚未发送的队列，晚到的快照不能倒退序号和代次', () => {
  const sent: Array<[number, bigint]> = []
  const input = new TerminalInput(async (data, _, sequence) => {sent.push([data[0]!, sequence])}, () => {})
  input.update(5n, 0n, true)
  input.push(Uint8Array.of(1)); input.push(Uint8Array.of(2))
  input.update(5n, 1n, true)
  input.acknowledge(5n, 2n)
  input.update(5n, 0n, true)
  input.update(4n, 0n, false)
  input.push(Uint8Array.of(3))
  assert.deepEqual(sent, [[1, 1n], [2, 2n], [3, 3n]])
  input.dispose()
})

for (const transition of ['generation', 'acknowledged', 'disposed'] as const) {
  test(`迟到的发送失败不能影响已${transition}的输入`, async () => {
    let reject!: (reason: Error) => void
    let writes = 0
    const changes: boolean[] = []
    const input = new TerminalInput(() => {
      writes++
      return writes === 1 ? new Promise<void>((_, fail) => { reject = fail }) : Promise.resolve()
    }, frozen => changes.push(frozen))
    input.update(1n, 0n, true)
    input.push(Uint8Array.of(1))
    if (transition === 'generation') input.update(2n, 0n, true)
    else if (transition === 'acknowledged') input.acknowledge(1n, 1n)
    else input.dispose()
    if (transition !== 'disposed') input.push(Uint8Array.of(2))
    const count = changes.length
    reject(new Error('旧发送失败'))
    await Promise.resolve()
    assert.equal(changes.length, count)
    assert.equal(changes.includes(true), false)
    input.dispose()
  })
}
