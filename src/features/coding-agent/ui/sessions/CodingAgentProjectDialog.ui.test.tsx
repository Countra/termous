import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import { CodingAgentProjectDialog } from './CodingAgentProjectDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
const { pickDirectory } = vi.hoisted(() => ({ pickDirectory: vi.fn<() => Promise<string[]>>() }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ files: { pickDirectory } }) }))

test('项目编辑只在手动确认后提交，失败保留目录和草稿，取消不写入', async () => {
  const user = userEvent.setup(), close = vi.fn(), save = vi.fn().mockRejectedValueOnce(new Error('fixture save failed')).mockResolvedValue(undefined)
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentProjectDialog close={close} save={save} /></ConfigProvider>)
  await user.type(screen.getByRole('textbox', { name: 'codingAgent.projectName' }), 'Project')
  await user.click(screen.getByRole('button', { name: 'codingAgent.addDirectory' }))
  await user.type(screen.getByRole('textbox', { name: 'codingAgent.directory 1' }), 'D:\\workspace')
  expect(save).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(screen.getByText('fixture save failed')).toBeVisible())
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: 'codingAgent.directory 1' })).toHaveValue('D:\\workspace')
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
  expect(save).toHaveBeenLastCalledWith({ name: 'Project', directories: [{ id: expect.any(String), path: 'D:\\workspace' }] })
})

test('取消项目编辑保留原始记录且不调用保存', async () => {
  const user = userEvent.setup(), close = vi.fn(), save = vi.fn()
  const project = { id: 'project', name: 'Original', directories: [{ id: 'dir', path: '/project' }], revision: 1, created_at: 1, updated_at: 1 }
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentProjectDialog project={project} close={close} save={save} /></ConfigProvider>)
  await user.clear(screen.getByRole('textbox', { name: 'codingAgent.projectName' }))
  await user.type(screen.getByRole('textbox', { name: 'codingAgent.projectName' }), 'Changed')
  await user.click(screen.getByRole('button', { name: 'codingAgent.cancel' }))
  expect(close).toHaveBeenCalledTimes(1)
  expect(save).not.toHaveBeenCalled()
  expect(project.name).toBe('Original')
})

test('项目保存期间退出弹窗，迟到成功不能再关闭父级新弹窗', async () => {
  const user = userEvent.setup(), close = vi.fn()
  let finish!: () => void
  const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentProjectDialog close={close} save={save} /></ConfigProvider>)
  await user.type(screen.getByRole('textbox', { name: 'codingAgent.projectName' }), 'Project')
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  expect(save).toHaveBeenCalledTimes(1)
  view.unmount()
  await act(async () => finish())
  expect(close).not.toHaveBeenCalled()
})

test('目录选择的迟到结果按最新草稿去重并遵守目录上限', async () => {
  const user = userEvent.setup(), close = vi.fn(), save = vi.fn()
  let finish!: (paths: string[]) => void
  pickDirectory.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const project = { id: 'project', name: 'Project', directories: [{ id: 'dir', path: '/original' }], revision: 1, created_at: 1, updated_at: 1 }
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentProjectDialog project={project} close={close} save={save} /></ConfigProvider>)
  await user.click(screen.getByRole('button', { name: 'codingAgent.chooseDirectory' }))
  await user.clear(screen.getByRole('textbox', { name: 'codingAgent.directory 1' }))
  await user.type(screen.getByRole('textbox', { name: 'codingAgent.directory 1' }), '/chosen')
  await act(async () => finish(['/chosen']))
  expect(screen.getAllByRole('textbox', { name: /^codingAgent.directory / })).toHaveLength(1)
  view.unmount()

  const fullProject = { ...project, directories: Array.from({ length: 19 }, (_, index) => ({ id: String(index), path: `/project/${index}` })) }
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentProjectDialog project={fullProject} close={close} save={save} /></ConfigProvider>)
  await user.click(screen.getByRole('button', { name: 'codingAgent.chooseDirectory' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.addDirectory' }))
  await act(async () => finish(['/chosen']))
  expect(screen.getAllByRole('textbox', { name: /^codingAgent.directory / })).toHaveLength(20)
})

test('提交后迟到的目录选择不能改动失败后保留的草稿', async () => {
  const user = userEvent.setup(), close = vi.fn(), save = vi.fn().mockRejectedValue(new Error('fixture save failed'))
  let finish!: (paths: string[]) => void
  pickDirectory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentProjectDialog close={close} save={save} /></ConfigProvider>)
  await user.type(screen.getByRole('textbox', { name: 'codingAgent.projectName' }), 'Project')
  await user.click(screen.getByRole('button', { name: 'codingAgent.chooseDirectory' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(screen.getByText('fixture save failed')).toBeVisible())
  await act(async () => finish(['/late']))
  expect(screen.queryAllByRole('textbox', { name: /^codingAgent.directory / })).toHaveLength(0)
  expect(save).toHaveBeenCalledExactlyOnceWith({ name: 'Project', directories: [] })
})
