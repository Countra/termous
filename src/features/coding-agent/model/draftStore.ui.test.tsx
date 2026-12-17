import { expect, test } from 'vitest'
import { CodingAgentDraftStore } from './draftStore'

test('待确认期间仅改档位仍需核对原请求，迟到回执只清除对应稿件', () => {
  const store = new CodingAgentDraftStore()
  const receipt = { source_id: 's', generation: 'g', id: 'op', action: 'send', session_id: 'thread', state: 'completed', created_at: 'now' } as const
  store.update('thread', draft => ({ ...draft, text: 'first', options: { effort: 'high' } }))
  store.pending('thread', 'op', store.begin('thread')!)
  store.update('thread', draft => ({ ...draft, options: { effort: 'low' } }))
  store.reconcile({ ...receipt, id: 'another' })
  expect(store.awaitingReceipt('thread')).toBe(true)
  store.reconcile(receipt)
  expect(store.get('thread').draft).toMatchObject({ text: '', options: { effort: 'low' } })
  expect(store.awaitingReceipt('thread')).toBeFalsy()
})

test('发送成功只释放本次已提交且没有再修改的参数', () => {
  const store = new CodingAgentDraftStore()
  store.update('thread', (draft) => ({ ...draft, text: 'first', options: { model: 'native', effort: 'high', mode: 'plan' } }))
  const submitted = store.begin('thread')!
  store.update('thread', (draft) => ({ ...draft, text: 'next', options: { ...draft.options, effort: 'low', approval: 'never' } }))
  store.finish('thread', submitted, true)
  expect(store.get('thread').draft).toMatchObject({ text: 'next', options: { effort: 'low', approval: 'never' } })
  expect(store.get('thread').draft.options.model).toBeUndefined()
  expect(store.get('thread').draft.options.mode).toBeUndefined()
})

test('回执未知时移除模式前缀或重建相同附件仍保护原消息，核对后保留新选择的模型和档位', () => {
  const store = new CodingAgentDraftStore()
  const options = { model: 'native', effort: 'high' }
  store.update('t', draft => ({ ...draft, text: '/persistent task', options, skillIds: ['first'],
    fileRefs: [{ kind: 'file', path: '/a' }], reasoning: { base: options } }))
  store.pending('t', 'op', store.begin('t')!)
  const next = { model: 'native', effort: 'low' }
  store.update('t', draft => ({ ...draft, text: 'task', options: next, reasoning: { base: options },
    fileRefs: [{ kind: 'file', path: '/a' }], skillIds: ['first'] }))
  expect(store.awaitingReceipt('t')).toBe(true)
  store.update('t', draft => ({ ...draft, skillIds: ['second'] }))
  expect(store.awaitingReceipt('t')).toBe(false)
  store.reconcile({ source_id: 's', generation: 'g', id: 'op', action: 'send', session_id: 't', state: 'completed', created_at: 'now' })
  expect(store.get('t').draft).toMatchObject({ text: 'task', options: next, skillIds: ['second'] })
})

test.each(['steer', 'queue-add'] as const)('%s 核对失败允许重试，核对成功保留新草稿和未应用的模型参数', action => {
  const store = new CodingAgentDraftStore()
  const operation = { source_id: 's', generation: 'g', id: 'op', action, session_id: 'thread', created_at: 'now' }
  store.update('thread', draft => ({ ...draft, text: 'first', options: { effort: 'high' }, skillIds: ['old'] }))
  store.pending('thread', operation.id, store.begin('thread', action)!)
  store.reconcile({ ...operation, state: 'failed' })
  expect(store.awaitingReceipt('thread')).toBe(false)
  expect(store.get('thread').draft.text).toBe('first')
  store.pending('thread', 'retry', store.begin('thread', action)!)
  store.update('thread', draft => ({ ...draft, text: 'next', skillIds: [...draft.skillIds, 'new'] }))
  store.reconcile({ ...operation, id: 'retry', state: 'completed' })
  expect(store.get('thread').draft).toMatchObject({ text: 'next', options: { effort: 'high' }, skillIds: ['new'] })
})

test('失败、立即补充及排队不清除尚未应用的参数', () => {
  const store = new CodingAgentDraftStore()
  store.update('thread', (draft) => ({ ...draft, options: { effort: 'high', mode: 'plan' } }))
  store.begin('thread')
  store.finish('thread')
  expect(store.get('thread').draft.options).toEqual({ effort: 'high', mode: 'plan' })
  const submitted = store.begin('thread')!
  store.finish('thread', submitted)
  expect(store.get('thread').draft.options).toEqual({ effort: 'high', mode: 'plan' })
})

test('发送成功后释放已提交的 Skill，保留等待期间加入的 Skill', () => {
  const store = new CodingAgentDraftStore()
  store.update('thread', draft => ({ ...draft, skillIds: ['first', 'second'] }))
  const submitted = store.begin('thread')!
  store.update('thread', draft => ({ ...draft, skillIds: ['second', 'third'] }))
  store.finish('thread', submitted)
  expect(store.get('thread').draft.skillIds).toEqual(['third'])
})
