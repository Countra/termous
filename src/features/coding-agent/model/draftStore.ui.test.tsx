import { expect, test } from 'vitest'
import { CodingAgentDraftStore } from './draftStore'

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
