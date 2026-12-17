import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import { uniqueDirectories } from '../../model/sessionDirectories'
import { CodingAgentHost, type CodingAgentHostControls } from '../hostControls'
import { CodingAgentSessionCreateDialog } from './CodingAgentSessionCreateDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const { pickDirectory } = vi.hoisted(() => ({ pickDirectory: vi.fn<() => Promise<string[]>>() }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ files: { pickDirectory } }) }))

const path = 'D:\\Team\\Project'
const projects = [
  { id: 'one', name: 'Single', directories: [{ id: 'a', path }] },
  { id: 'two', name: 'Multi', directories: [{ id: 'b', path: '/src/web' }, { id: 'c', path: '/src/core' }] },
].map(project => ({ ...project, revision: 1, created_at: 1, updated_at: 1 }))

function setup(initialProjectId: string, recent: string[], host?: CodingAgentHostControls) {
  const start = vi.fn().mockResolvedValue(undefined)
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentHost.Provider value={host}>
    <CodingAgentSessionCreateDialog projects={projects} initialProjectId={initialProjectId}
      recent={recent} busy={false} close={vi.fn()} start={start} />
  </CodingAgentHost.Provider></ConfigProvider>)
  return { start, user: userEvent.setup(), directory: screen.getByRole('combobox', { name: 'codingAgent.directory' }),
    create: screen.getByRole('button', { name: 'codingAgent.createSession' }) }
}

test('合并同一路径的不同写法，按首次出现的顺序保留原文及 POSIX 大小写', () => {
  expect(uniqueDirectories([' ', '/', '/Src/', '/src', '/Src', path, 'd:/team/project/', 'D:/'])).toEqual(
    ['/', '/Src/', '/src', path, 'D:/'])
})

test('单目录项目直接预填，历史中只有相同目录时不展示重复选项', async () => {
  const { user, start, directory, create } = setup('one', [path, 'd:/team/PROJECT/'])
  expect(directory).toHaveValue(path)
  await user.click(directory)
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  expect(screen.queryByText('codingAgent.recentDirectories')).not.toBeInTheDocument()
  await user.click(create)
  expect(start).toHaveBeenCalledWith(path, 'one')
})

test('切换多目录项目清空旧路径，项目与最近目录分组去重，键盘选中后再确认创建', async () => {
  const { user, start, directory, create } = setup('one', ['/src/web/', '/src/mobile', '/src/mobile/'])
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.sessionProject' }))
  await user.click(await screen.findByText('Multi'))
  expect(directory).toHaveValue('')
  expect(create).toBeDisabled()
  await user.click(directory)
  await waitFor(() => expect(screen.getByText('codingAgent.projectDirectories')).toBeVisible())
  expect(screen.getByText('codingAgent.recentDirectories')).toBeVisible()
  expect(screen.getAllByRole('option')).toHaveLength(3)
  await user.keyboard('mobile')
  expect(screen.getAllByRole('option')).toHaveLength(1)
  fireEvent.keyDown(directory, { key: 'ArrowDown', keyCode: 40, which: 40 })
  fireEvent.keyDown(directory, { key: 'Enter', keyCode: 13, which: 13 })
  expect(directory).toHaveValue('/src/mobile')
  expect(start).not.toHaveBeenCalled()
  await user.click(create)
  expect(start).toHaveBeenCalledWith('/src/mobile', 'two')
})

test('浏览目录时保留用户的新输入，迟到结果不能覆盖，选择失败允许重试', async () => {
  let finish!: (paths: string[]) => void
  pickDirectory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockRejectedValueOnce(new Error('picker unavailable')).mockResolvedValueOnce(['/picked'])
  const { user, directory, create, start } = setup('', [])
  const browse = screen.getByRole('button', { name: 'codingAgent.chooseDirectory' })
  await user.click(browse)
  await user.type(directory, '/edited')
  await act(async () => finish(['/late']))
  expect(directory).toHaveValue('/edited')
  await user.click(browse)
  expect(await screen.findByText('picker unavailable')).toBeVisible()
  await user.click(browse)
  expect(screen.queryByText('picker unavailable')).not.toBeInTheDocument()
  expect(directory).toHaveValue('/picked')
  await user.click(create)
  expect(start).toHaveBeenCalledWith('/picked', '')
})

test('远控只显示当前项目可执行的目录，浏览走被控端，不混入本机历史', async () => {
  const pick = vi.fn().mockResolvedValue(['/src/core/sub'])
  const { user, directory, start, create } = setup('two', ['/private'], {
    full: false, create: true, createInProject: id => id === 'two', createDirectories: () => ['/src/core'],
    manageProject: () => false, attachments: false, storageKey: 'test', permits: () => false, pick, select: vi.fn(),
  })
  expect(directory).toHaveValue('/src/core')
  await user.clear(directory)
  await user.click(directory)
  await waitFor(() => expect(screen.getByText('core')).toBeVisible())
  expect(screen.getAllByRole('option')).toHaveLength(1)
  expect(screen.queryByText('codingAgent.recentDirectories')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'codingAgent.chooseDirectory' }))
  expect(pick).toHaveBeenCalledWith({ projectId: 'two', directory: '' })
  await user.click(create)
  expect(start).toHaveBeenCalledWith('/src/core/sub', 'two')
})
