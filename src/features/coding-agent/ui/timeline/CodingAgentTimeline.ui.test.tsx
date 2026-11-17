import { App, ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentItem } from '#common/coding-agent'
import type { CodingAgentGateway, CodingAgentHistoryWindow } from '#entities/coding-agent'
import { CodingAgentTimeline } from './CodingAgentTimeline'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const items: CodingAgentItem[] = [
  { id: 'user', turn_id: 'turn', kind: 'userMessage', text: 'Please inspect' },
  { id: 'comment', turn_id: 'turn', kind: 'agentMessage', phase: 'commentary', text: 'I am inspecting' },
  { id: 'command', turn_id: 'turn', kind: 'commandExecution', status: 'completed', text: 'command output' },
  { id: 'files', turn_id: 'turn', kind: 'fileChange', status: 'completed', text: '', files: [{ path: '/workspace/test.ts', kind: 'update', diff: '--- a/test.ts\n+++ b/test.ts\n@@ -1 +1 @@\n-before\n+after' }] },
  { id: 'answer', turn_id: 'turn', kind: 'agentMessage', phase: 'final_answer', text: 'Final response' },
]
function fixture(running = false, values = items) {
  const api = { image: vi.fn() } as unknown as CodingAgentGateway, processViews = new Map<string, boolean>()
  const history: CodingAgentHistoryWindow = { items: values, mode: 'items', truncated: false, evicted: false, dirty: false, revision: 1 }
  const props = { api, processViews, history, scope: { source_id: 'source', generation: 'one' }, session: 'session', activeTurn: 'turn', running, reading: false, older: vi.fn().mockResolvedValue(undefined) }
  const view = (changes = {}) => <ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentTimeline {...props} {...changes} /></App></ConfigProvider>
  return { ...render(view()), props, view }
}

test('最终正文独立展示一次，折叠和展开不发起内容查询', async () => {
  const user = userEvent.setup(), f = fixture()
  expect(screen.getAllByText('Please inspect')).toHaveLength(1)
  expect(screen.getAllByText('Final response')).toHaveLength(1)
  const toggle = screen.getByRole('button', { name: 'codingAgent.worked' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('I am inspecting')).not.toBeVisible()
  await user.click(toggle)
  expect(screen.getByText('I am inspecting')).toBeVisible()
  await user.click(toggle)
  expect(screen.getByText('I am inspecting')).not.toBeVisible()
  expect(f.props.api.image).not.toHaveBeenCalled()
})

test('运行时展开，完成后自动折叠，手动展开跨卸载保留', async () => {
  const user = userEvent.setup(), f = fixture(true)
  expect(screen.getByText('I am inspecting')).toBeVisible()
  f.rerender(f.view({ running: false }))
  await waitFor(() => expect(screen.getByText('I am inspecting')).not.toBeVisible())
  await user.click(screen.getByRole('button', { name: 'codingAgent.worked' }))
  f.unmount()
  render(f.view({ running: false }))
  expect(screen.getByText('I am inspecting')).toBeVisible()
})

test('失败或缺少权威最终阶段时保持过程可见，不借用普通正文判断', () => {
  const f = fixture(false, items.filter(item => item.id !== 'answer'))
  expect(screen.getByText('I am inspecting')).toBeVisible()
  f.rerender(f.view({ history: { ...f.props.history, items }, status: 'failed' }))
  expect(screen.getByText('I am inspecting')).toBeVisible()
})

test('过程内有焦点时延迟自动折叠，离开后才收起', async () => {
  const f = fixture(true)
  const step = screen.getByText('commandExecution').closest('summary')!
  step.focus()
  expect(step).toHaveFocus()
  f.rerender(f.view({ running: false }))
  expect(screen.getByText('I am inspecting')).toBeVisible()
  screen.getByRole('button', { name: 'codingAgent.worked' }).focus()
  fireEvent.focusOut(step)
  await waitFor(() => expect(screen.getByText('I am inspecting')).not.toBeVisible())
})

test('最终文件摘要外显，查看原生差异不依赖展开过程', async () => {
  const user = userEvent.setup()
  fixture()
  const card = screen.getByRole('region', { name: 'codingAgent.fileChange' })
  expect(card).toBeVisible()
  expect(within(card).getByText('+1')).toBeVisible()
  expect(within(card).getByText('−1')).toBeVisible()
  await user.click(within(card).getByRole('button', { name: 'codingAgent.viewChanges' }))
  const dialog = screen.getByRole('dialog')
  await waitFor(() => expect(within(dialog).getByText('+after')).toBeVisible())
  expect(screen.getByRole('button', { name: 'codingAgent.worked' })).toHaveAttribute('aria-expanded', 'false')
})

test('无阶段正文、工具和执行中追加提问保留原生顺序', () => {
  const values: CodingAgentItem[] = [
    { id: 'intro', turn_id: 'turn', kind: 'agentMessage', text: 'Before command' },
    { id: 'tool', turn_id: 'turn', kind: 'commandExecution', text: 'command output' },
    { id: 'plain', turn_id: 'turn', kind: 'agentMessage', text: 'After command' },
    { id: 'input', turn_id: 'turn', kind: 'userMessage', text: 'Additional question' },
    { id: 'reply', turn_id: 'turn', kind: 'agentMessage', text: 'Additional reply' },
  ]
  fixture(false, values)
  const ordered = ['Before command', 'command output', 'After command', 'Additional question', 'Additional reply'].map(text => screen.getByText(text))
  for (let index = 1; index < ordered.length; index++) expect(ordered[index - 1].compareDocumentPosition(ordered[index]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByRole('button', { name: 'codingAgent.worked' })).toHaveAttribute('aria-expanded', 'true')
})

test('正文选区在终态到达后保留，取消选区后自动折叠', async () => {
  const f = fixture(true), text = screen.getByText('I am inspecting')
  const range = document.createRange(), selection = document.getSelection()!
  range.selectNodeContents(text)
  selection.removeAllRanges(); selection.addRange(range)
  f.rerender(f.view({ running: false }))
  expect(text).toBeVisible()
  expect(selection.toString()).toBe('I am inspecting')
  selection.removeAllRanges(); fireEvent(document, new Event('selectionchange'))
  await waitFor(() => expect(text).not.toBeVisible())
})

test('跨越整个过程区域的选区也延迟自动折叠', async () => {
  const f = fixture(true), process = screen.getByText('I am inspecting')
  const range = document.createRange(), selection = document.getSelection()!
  range.setStartBefore(screen.getByText('Please inspect'))
  range.setEndAfter(screen.getByText('Final response'))
  selection.removeAllRanges(); selection.addRange(range)
  f.rerender(f.view({ running: false }))
  expect(process).toBeVisible()
  expect(selection.toString()).toContain('I am inspecting')
  selection.removeAllRanges(); fireEvent(document, new Event('selectionchange'))
  await waitFor(() => expect(process).not.toBeVisible())
})

test('计划独立展示，展开阅读不改变消息历史', async () => {
  const user = userEvent.setup(), plan: CodingAgentItem = { id: 'plan', turn_id: 'turn', kind: 'plan', text: '# Native plan\n\nKeep the native steps' }
  const f = fixture(false, [items[0], plan])
  expect(screen.getByRole('region', { name: 'Plan' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'codingAgent.expandPlan' }))
  const dialog = screen.getByRole('dialog', { name: 'Plan' })
  await waitFor(() => expect(within(dialog).getByRole('heading', { name: 'Native plan' })).toBeVisible())
  expect(f.props.history.items).toEqual([items[0], plan])
})

test('被裁剪的原生差异明确提示，不展示不完整的精确行数', () => {
  fixture(false, items.map(item => item.kind === 'fileChange' ? { ...item, truncated: true } : item))
  const card = screen.getByRole('region', { name: 'codingAgent.fileChange' })
  expect(within(card).getByText('codingAgent.trimmed')).toBeVisible()
  expect(within(card).queryByText('+1')).not.toBeInTheDocument()
})
