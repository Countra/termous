import {expect, it, vi} from 'vitest'
import {NoteForwardRuntime, noteForwardKey} from './forwardRuntime'

it('提交响应丢失后用原操作 ID 补查，拒绝重复启动和撤权后的迟到回执', async () => {
  const source = {note_id: 'note_1', revision: 2, block_digest: 'a'.repeat(64)}
  const key = noteForwardKey(source)
  const start = vi.fn().mockRejectedValue(new Error('link closed'))
  const receipt = vi.fn().mockImplementation((id: string) => Promise.resolve({operation_id: id, instance_id: 'fwd_1'}))
  const runtime = new NoteForwardRuntime({start, receipt, preview: vi.fn(), task: vi.fn()})
  await runtime.start(source, 'preview')
  const id = runtime.get(key)?.operation
  expect(runtime.pending()?.status).toBe('pending')
  await runtime.start(source, 'preview')
  expect(start).toHaveBeenCalledTimes(1)
  await runtime.reconcile()
  expect(receipt).toHaveBeenCalledWith(id)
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
  const runtime = new NoteForwardRuntime({start, receipt, preview: vi.fn(), task: vi.fn()})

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
