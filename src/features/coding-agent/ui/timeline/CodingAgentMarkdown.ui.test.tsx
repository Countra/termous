import { App, ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { CodingAgentMarkdown } from './CodingAgentMarkdown'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
afterEach(() => { vi.unstubAllGlobals() })

function renderReply(text: string) {
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentMarkdown
    item={{ id: 'file-message', turn_id: 'turn', kind: 'agentMessage', text }} text={text}
    api={{} as CodingAgentGateway} scope={{ source_id: 'source', generation: 'connection' }}
    session="session" directory={'D:\\workspace'} />
  </App></ConfigProvider>)
}

test('回复里的文件引用单击打开，右键与键盘菜单操作同一完整路径', async () => {
  const user = userEvent.setup()
  const openReference = vi.fn().mockResolvedValue({ ok: true }), writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('termous', { codingAgentFiles: { openReference }, clipboard: { writeText } })
  renderReply('[设置](D:/workspace/my%20project/settings.ts:24:6) · [说明](docs/README.md#L12)')
  const settings = screen.getByRole('button', { name: '设置' })
  await user.click(settings)
  expect(openReference).toHaveBeenCalledExactlyOnceWith('open', 'D:\\workspace\\my project\\settings.ts')
  fireEvent.contextMenu(settings)
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.openFileReferenceDirectory' }))
  expect(openReference).toHaveBeenLastCalledWith('directory', 'D:\\workspace\\my project\\settings.ts')
  await waitFor(() => expect(settings).toHaveFocus())
  await user.keyboard('{Shift>}{F10}{/Shift}')
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.copyFileReferencePath' }))
  expect(writeText).toHaveBeenCalledExactlyOnceWith('D:\\workspace\\my project\\settings.ts')
  const docs = screen.getByRole('button', { name: '说明' })
  fireEvent.contextMenu(docs)
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.openFileReference' }))
  expect(openReference).toHaveBeenLastCalledWith('open', 'D:\\workspace\\docs\\README.md')
})

test('网页与远程文件地址保留各自行为，缺少桌面桥接时本地链接仍可复制', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('termous', undefined)
  renderReply('[网页](https://example.test/a.ts) · [远程文件](file://host/a.md) · [本机文件](file:///D:/workspace/a%20b.md)')
  expect(screen.getByRole('link', { name: '网页' })).toHaveAttribute('href', 'https://example.test/a.ts')
  expect(screen.getByText('远程文件').closest('a, button')).toBeNull()
  await user.click(screen.getByRole('button', { name: '本机文件' }))
  expect(await screen.findByRole('menuitem', { name: 'codingAgent.openFileReference' })).toHaveAttribute('aria-disabled', 'true')
  await user.click(screen.getByRole('menuitem', { name: 'codingAgent.copyFileReferencePath' }))
  expect(await navigator.clipboard.readText()).toBe('D:\\workspace\\a b.md')
})
