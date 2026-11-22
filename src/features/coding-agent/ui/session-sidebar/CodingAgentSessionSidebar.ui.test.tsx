import { ConfigProvider } from 'antd'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useContext } from 'react'
import { CodingAgentSessionSidebar } from './CodingAgentSessionSidebar'
import { CodingAgentSessionSidebarContext } from './sessionSidebarContext'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { title?: string }) => options?.title ? `${key} ${options.title}` : key }),
}))

const storageKey = 'termous.coding-agent.session-sidebar-width.v1'

beforeEach(() => window.localStorage.removeItem(storageKey))
afterEach(() => window.localStorage.removeItem(storageKey))

function FilePreviewButton({ tab, children }: { tab: string; children: string }) {
  const sidebar = useContext(CodingAgentSessionSidebarContext)
  return <button type="button" onClick={event => sidebar?.openTab(tab, event.currentTarget)}>{children}</button>
}

function view() {
  return <ConfigProvider theme={{ token: { motion: false } }}>
    <CodingAgentSessionSidebar tabs={[
      { key: 'file', title: '文件预览', icon: null, content: <textarea aria-label="标签内状态" /> },
      { key: 'diff', title: '文件差异', icon: null, content: <span>示例文件差异</span> },
    ]}>
      <FilePreviewButton tab="file">查看文件</FilePreviewButton>
      <FilePreviewButton tab="diff">查看差异</FilePreviewButton>
    </CodingAgentSessionSidebar>
  </ConfigProvider>
}

test('没有注册功能页时仍可打开和收起侧栏', async () => {
  const user = userEvent.setup()
  render(<CodingAgentSessionSidebar tabs={[]}><span>会话</span></CodingAgentSessionSidebar>)
  const toggle = screen.getByRole('button', { name: 'codingAgent.sessionSidebar.show' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await user.click(toggle)
  const panel = screen.getByRole('complementary')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(panel).toHaveTextContent('codingAgent.sessionSidebar.empty')
  expect(within(panel).queryByRole('tablist')).toBeNull()
  expect(panel).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(toggle).toHaveFocus()
})

test('选择、收起和关闭标签时保留其他标签状态并恢复焦点', async () => {
  const user = userEvent.setup()
  render(view())
  const trigger = screen.getByRole('button', { name: '查看文件' })
  expect(screen.getByRole('button', { name: 'codingAgent.sessionSidebar.show' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('tab')).toBeNull()
  await user.click(trigger)
  const panel = within(screen.getByRole('complementary'))
  const file = panel.getByRole('tab', { name: '文件预览' })
  const draft = panel.getByRole('textbox', { name: '标签内状态' })
  expect(panel.getAllByRole('tab')).toHaveLength(1)
  await user.type(draft, 'keep view')
  const diffTrigger = screen.getByRole('button', { name: '查看差异' })
  await user.click(diffTrigger)
  const diff = panel.getByRole('tab', { name: '文件差异' })
  expect(diff).toHaveFocus()
  expect(panel.getByRole('tabpanel', { name: '文件差异' })).toHaveTextContent('示例文件差异')
  await user.keyboard('{ArrowLeft}')
  expect(file).toHaveFocus()
  expect(draft).toHaveValue('keep view')
  await user.keyboard('{Escape}')
  expect(diffTrigger).toHaveFocus()
  expect(screen.queryByRole('complementary')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'codingAgent.sessionSidebar.show' }))
  expect(panel.getAllByRole('tab')).toHaveLength(2)
  expect(draft).toHaveValue('keep view')
  await user.click(panel.getByRole('button', { name: 'codingAgent.sessionSidebar.closeTab 文件预览' }))
  expect(diff).toHaveFocus()
  await user.keyboard('{Delete}')
  expect(panel.getByText('codingAgent.sessionSidebar.empty')).toBeVisible()
  expect(screen.getByRole('complementary')).toHaveFocus()
  const toggle = screen.getByRole('button', { name: 'codingAgent.sessionSidebar.hide' })
  await user.click(toggle)
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await user.click(trigger)
  expect(screen.getAllByRole('tab')).toHaveLength(1)
  expect(screen.getByRole('textbox', { name: '标签内状态' })).toHaveValue('')
})

test('向左拖宽并记住设置，键盘和双击可以调整或复位', async () => {
  const user = userEvent.setup()
  const fixture = render(view())
  await user.click(screen.getByRole('button', { name: '查看文件' }))
  const separator = screen.getByRole('separator')
  expect(separator).toHaveAttribute('aria-valuenow', '430')
  fireEvent.pointerDown(separator, { button: 0, clientX: 720 })
  fireEvent.pointerMove(window, { clientX: 610 })
  fireEvent.pointerUp(window)
  expect(separator).toHaveAttribute('aria-valuenow', '540')
  expect(window.localStorage.getItem(storageKey)).toBe('540')
  fixture.unmount()
  render(view())
  await user.click(screen.getByRole('button', { name: '查看文件' }))
  const reopened = screen.getByRole('separator')
  expect(reopened).toHaveAttribute('aria-valuenow', '540')
  reopened.focus()
  await user.keyboard('{ArrowRight}')
  expect(reopened).toHaveAttribute('aria-valuenow', '516')
  fireEvent.doubleClick(reopened)
  expect(reopened).toHaveAttribute('aria-valuenow', '430')
  expect(document.body).not.toHaveAttribute('data-panel-resizing')
})
