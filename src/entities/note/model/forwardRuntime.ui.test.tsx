import {expect, it, vi} from 'vitest'
import {NoteForwardRuntime, noteForwardKey} from './forwardRuntime'

it('提交响应丢失后用原操作 ID 补查，拒绝重复启动和撤权后的迟到回执', async () => {
  const source = {note_id: 'note_1', revision: 2, block_digest: 'a'.repeat(64)}
  const key = noteForwardKey(source)
  const start = vi.fn().mockRejectedValue(new Error('link closed'))
  const receipt = vi.fn().mockImplementation((id: string) => Promise.resolve({operation_id: id, instance_id: 'fwd_1'}))
  const runtime = new NoteForwardRuntime({start, receipt, stop: vi.fn(), preview: vi.fn(), task: vi.fn()})
  await runtime.start(source, 'preview')
  const id = runtime.get(key)?.operation
  expect(runtime.pending()?.status).toBe('pending')
  await runtime.start(source, 'preview')
  expect(start).toHaveBeenCalledTimes(1)
  await runtime.reconcile()
  expect(receipt).toHaveBeenCalledWith(id, 'start')
  expect(runtime.get(key)?.instance).toBe('fwd_1')

  runtime.invalidate()
  await runtime.start(source, 'preview')
  const checking = runtime.reconcile()
  runtime.invalidate()
  await checking
  expect(runtime.get(key)).toBeUndefined()
})

it('结束核对允许处理其他笔记，并忽略原操作的迟到回执', async () => {
  const first = {note_id: 'note_1', revision: 2, block_digest: 'a'.repeat(64)}
  const second = {...first, note_id: 'note_2'}
  const start = vi.fn().mockRejectedValueOnce({code: 'remote_policy_changed'}).mockResolvedValueOnce({operation_id: ''})
  let complete!: (value: {operation_id: string; instance_id: string}) => void
  const receipt = vi.fn().mockImplementationOnce(() => new Promise(resolve => {complete = resolve}))
    .mockImplementationOnce(async (id: string) => ({operation_id: id, instance_id: 'new_task'}))
  const runtime = new NoteForwardRuntime({start, receipt, stop: vi.fn(), preview: vi.fn(), task: vi.fn()})

  await runtime.start(first, 'preview')
  const id = runtime.pending()!.operation
  const checking = runtime.reconcile()
  runtime.dismissPending(id)
  expect(runtime.get(noteForwardKey(first))?.status).toBe('unconfirmed')
  await runtime.start(second, 'preview')
  await runtime.reconcile()
  complete({operation_id: id, instance_id: 'old_task'})
  await checking

  expect(start).toHaveBeenCalledTimes(2)
  expect(runtime.get(noteForwardKey(first))?.instance).toBeUndefined()
  expect(runtime.get(noteForwardKey(second))?.instance).toBe('new_task')
})

it('同一正文块保留实例归属，停止请求只发送一次', async () => {
  const source = {note_id: 'note_1', revision: 2, block_digest: 'a'.repeat(64)}
  const edited = {...source, revision: 3}
  const key = noteForwardKey(source)
  let acknowledge!: () => void
  const stop = vi.fn((instance_id: string, operation_id: string) => new Promise<{operation_id: string; instance_id: string}>(resolve => {
    acknowledge = () => resolve({operation_id, instance_id})
  }))
  const runtime = new NoteForwardRuntime({
    preview: vi.fn(), task: vi.fn(), receipt: vi.fn(), stop,
    start: async (_source, _version, operation_id) => ({operation_id, instance_id: 'fwd_1'}),
  })

  await runtime.start(source, 'preview')
  await runtime.stop(edited, 'unrelated')
  await runtime.stop({...edited, block_digest: 'b'.repeat(64)}, 'fwd_1')
  expect(stop).not.toHaveBeenCalled()
  const request = runtime.stop(edited, 'fwd_1')
  await runtime.stop(edited, 'fwd_1')
  expect(stop).toHaveBeenCalledExactlyOnceWith('fwd_1', runtime.get(key)?.operation)
  acknowledge()
  await request
  expect(runtime.get(key)).toMatchObject({action: 'stop', status: 'accepted', instance: 'fwd_1'})
})

it('停止响应丢失时核对原回执，并从对应任务确认停止已受理', async () => {
  const source = {note_id: 'note_1', revision: 2, block_digest: 'a'.repeat(64)}
  const task = vi.fn().mockResolvedValueOnce({status: 'running'}).mockResolvedValueOnce({status: 'cleanup_pending'})
  const receipt = vi.fn(async (operation_id: string) => ({operation_id, instance_id: 'unrelated'}))
  const stop = vi.fn().mockRejectedValue(new Error('response lost'))
  const runtime = new NoteForwardRuntime({
    preview: vi.fn(), task, receipt, stop,
    start: async (_source, _version, operation_id) => ({operation_id, instance_id: 'fwd_1'}),
  })

  await runtime.start(source, 'preview')
  await runtime.stop(source, 'fwd_1')
  const pending = runtime.pending()
  expect(pending).toMatchObject({action: 'stop', status: 'pending', instance: 'fwd_1'})
  await runtime.reconcile()
  expect(receipt).toHaveBeenCalledWith(pending?.operation, 'stop')
  expect(task).toHaveBeenLastCalledWith('fwd_1')
  expect(runtime.pending()).toBe(pending)

  await runtime.reconcile()
  expect(runtime.get(noteForwardKey(source))).toMatchObject({action: 'stop', status: 'accepted', instance: 'fwd_1'})
  expect(runtime.pending()).toBeUndefined()
  expect(stop).toHaveBeenCalledTimes(1)
})

it('撤权后迟到的停止状态不能恢复原实例', async () => {
  const source = {note_id: 'note_1', revision: 2, block_digest: 'a'.repeat(64)}
  let reply!: (value: {status: string}) => void
  const task = vi.fn(() => new Promise<{status: string}>(resolve => { reply = resolve }))
  const runtime = new NoteForwardRuntime({
    preview: vi.fn(), task, receipt: async () => undefined, stop: vi.fn().mockRejectedValue(new Error('response lost')),
    start: async (_source, _version, operation_id) => ({operation_id, instance_id: 'fwd_1'}),
  })

  await runtime.start(source, 'preview')
  await runtime.stop(source, 'fwd_1')
  const check = runtime.reconcile()
  await Promise.resolve()
  expect(task).toHaveBeenCalledWith('fwd_1')
  runtime.invalidate()
  reply({status: 'stopped'})
  await check
  expect(runtime.get(noteForwardKey(source))).toBeUndefined()
})
