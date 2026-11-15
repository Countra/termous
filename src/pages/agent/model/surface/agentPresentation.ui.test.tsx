import { expect, it } from 'vitest'
import { discardAgentSessionPresentation, type AgentPresentation } from './agentPresentation.ts'

it('删除会话同时回收主会话与归档过程状态，保留其他会话并允许窗口交接后重复清理', () => {
  const presentation: AgentPresentation = { expandedProcesses: { 'one:run:1:reply': true, 'archive:one:run:1:reply': true, 'two:run:1:reply': true },
    conversations: { one: { top: 5, follow: false }, 'archive:one': { top: 10, follow: false }, two: { top: 20, follow: true } } }
  discardAgentSessionPresentation(presentation, 'one')
  discardAgentSessionPresentation(presentation, 'one')
  expect(presentation.expandedProcesses).toEqual({ 'two:run:1:reply': true })
  expect(Object.keys(presentation.conversations!)).toEqual(['two'])
})
