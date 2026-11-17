import { expect, test } from 'vitest'
import { parseCodingAgentCommand, suggestedCodingAgentCommands } from './commands'
import { codingAgentContextUsage, formatContextTokens } from './contextUsage'

test('命令只识别输入起始的完整命令，路径与代码保持普通文本', () => {
  for (const text of ['/tmp/file', ' /plan', 'explain /plan', '```\n/plan\n```', '/model\nhello', 'D:/plan']) expect(parseCodingAgentCommand(text)).toBeUndefined()
  expect(parseCodingAgentCommand('/plan fix it\nand test')).toEqual({ name: 'plan', argument: 'fix it\nand test', known: true })
  expect(parseCodingAgentCommand('/plan')).toEqual({ name: 'plan', argument: '', known: true })
  expect(parseCodingAgentCommand('/unknown')?.known).toBe(false)
  expect(suggestedCodingAgentCommands('/p')).toEqual(['plan'])
  expect(suggestedCodingAgentCommands('/plan hello')).toEqual([])
  for (const command of ['settings', 'model', 'permissions']) expect(parseCodingAgentCommand(`/${command}`)?.known).toBe(false)
  expect(suggestedCodingAgentCommands('/')).toEqual(['plan', 'goal', 'skills', 'mcp', 'compact'])
  expect(parseCodingAgentCommand('/goal finish\nand test')).toMatchObject({ name: 'goal', argument: 'finish\nand test', known: true })
})

test('圆环只使用当前上下文，不减缓存也不累加推理 token', () => {
  const value = { input_tokens: 600000, output_tokens: 100000, total_tokens: 700000, cached_input_tokens: 500000, context_window: 258000, last: { input_tokens: 170000, output_tokens: 2000, total_tokens: 172000, cached_input_tokens: 150000, reasoning_output_tokens: 1000, cache_write_input_tokens: null } }
  expect(codingAgentContextUsage(value)).toEqual({ used: 172000, capacity: 258000, percent: 67, ratio: 2 / 3 })
  expect(codingAgentContextUsage({ ...value, last: undefined })).toBeUndefined()
  expect(codingAgentContextUsage({ ...value, context_window: 0 })).toBeUndefined()
  expect(codingAgentContextUsage({ ...value, context_window: 100000 })).toMatchObject({ percent: 172, ratio: 1 })
  expect(formatContextTokens(172000)).toBe('172K')
  expect(formatContextTokens(9500)).toBe('9.5K')
})
