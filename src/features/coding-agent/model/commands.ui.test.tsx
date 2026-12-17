import { expect, test } from 'vitest'
import { codingAgentTriggerAt, parseCodingAgentCommand, removeCodingAgentTrigger, suggestedCodingAgentCommands } from './commands'
import { codingAgentContextUsage, formatCodingAgentTokens } from './contextUsage'

test('命令只识别输入起始的完整命令，路径与代码保持普通文本', () => {
  for (const text of ['/tmp/file', ' /plan', 'explain /plan', '```\n/plan\n```', '/model\nhello', 'D:/plan']) expect(parseCodingAgentCommand(text)).toBeUndefined()
  expect(parseCodingAgentCommand('/plan fix it\nand test')).toEqual({ name: 'plan', argument: 'fix it\nand test', known: true })
  expect(parseCodingAgentCommand('/plan')).toEqual({ name: 'plan', argument: '', known: true })
  expect(parseCodingAgentCommand('/unknown')?.known).toBe(false)
  expect(suggestedCodingAgentCommands('p')).toEqual(['plan', 'persistent'])
  expect(parseCodingAgentCommand('/persistent fix it\nand test')).toEqual({ name: 'persistent', argument: 'fix it\nand test', known: true })
  expect(parseCodingAgentCommand('/persistent\nfix it')).toEqual({ name: 'persistent', argument: 'fix it', known: true })
  expect(suggestedCodingAgentCommands('plan hello')).toEqual([])
  for (const command of ['settings', 'model', 'permissions', 'skills']) expect(parseCodingAgentCommand(`/${command}`)?.known).toBe(false)
  expect(suggestedCodingAgentCommands('')).toEqual(['plan', 'goal', 'mcp', 'compact', 'persistent'])
  expect(parseCodingAgentCommand('/goal finish\nand test')).toMatchObject({ name: 'goal', argument: 'finish\nand test', known: true })
})

test('光标处支持行内命令和 Skill，确认后保留片段前后的文本', () => {
  const command = codingAgentTriggerAt('先 /plan 后续', '先 /pl'.length)!
  expect(command).toMatchObject({ kind: 'command', query: 'pl', fragment: '/plan' })
  expect(removeCodingAgentTrigger('先 /plan 后续', command)).toEqual({ text: '先 后续', caret: 2 })
  const skill = codingAgentTriggerAt('说明\n请用 @测试文档 检查', '说明\n请用 @测试'.length)!
  expect(skill).toMatchObject({ kind: 'skill', query: '测试', fragment: '@测试文档' })
  expect(removeCodingAgentTrigger('说明\n请用 @测试文档 检查', skill).text).toBe('说明\n请用 检查')
  for (const text of ['a/plan', 'https://example.test/plan', '读 /tmp/file', '邮箱 hello@example', '~~~md\n/run', '示例 \x60 /plan']) {
    expect(codingAgentTriggerAt(text, text.length)).toBeUndefined()
  }
  expect(codingAgentTriggerAt('a /pl', 3, 5)).toBeUndefined()
})

test('圆环只使用当前上下文，不减缓存也不累加推理 token', () => {
  const value = { input_tokens: 600000, output_tokens: 100000, total_tokens: 700000, cached_input_tokens: 500000, context_window: 258000, last: { input_tokens: 170000, output_tokens: 2000, total_tokens: 172000, cached_input_tokens: 150000, reasoning_output_tokens: 1000, cache_write_input_tokens: null } }
  expect(codingAgentContextUsage(value)).toEqual({ used: 172000, capacity: 258000, percent: 67, ratio: 2 / 3 })
  expect(codingAgentContextUsage({ ...value, last: undefined })).toBeUndefined()
  expect(codingAgentContextUsage({ ...value, context_window: 0 })).toBeUndefined()
  expect(codingAgentContextUsage({ ...value, context_window: 100000 })).toMatchObject({ percent: 172, ratio: 1 })
})

test('Token 用量以千为单位进位并保留两位小数', () => {
  expect(formatCodingAgentTokens(0)).toBe('0')
  expect(formatCodingAgentTokens(999)).toBe('999')
  expect(formatCodingAgentTokens(1_000)).toBe('1.00K')
  expect(formatCodingAgentTokens(9_505)).toBe('9.51K')
  expect(formatCodingAgentTokens(999_994)).toBe('999.99K')
  expect(formatCodingAgentTokens(999_995)).toBe('1.00M')
  expect(formatCodingAgentTokens(1_235_000)).toBe('1.24M')
  expect(formatCodingAgentTokens(999_995_000)).toBe('1.00B')
  expect(formatCodingAgentTokens(2_346_000_000)).toBe('2.35B')
})
