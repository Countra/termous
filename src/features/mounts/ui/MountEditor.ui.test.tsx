import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { describe, expect, it, vi } from 'vitest'
import type { FileAccessProfile } from '#entities/file-access-profile'
import { MountEditor } from './MountEditor'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, data?: { count?: number }) => `${key}${data?.count === undefined ? '' : ` ${data.count}`}` }) }))

const fileSource: FileAccessProfile = {
  id: 'source', name: 'Project / Docs', engine: 'sftp', engine_config_version: 1,
  config: { ssh_profile_id: 'ssh' }, is_default: false, sort_order: 0, created_at: '', updated_at: '',
}

function setup({
  temporary = false, editing = true, busy = false, fileProfiles = [], freeDrives = ['T:'], sourcePath, developmentMode,
}: {
  temporary?: boolean
  editing?: boolean
  busy?: boolean
  fileProfiles?: FileAccessProfile[]
  freeDrives?: string[]
  sourcePath?: string
  developmentMode?: boolean
} = {}) {
  const submit = vi.fn()
  const profile = { source_path: sourcePath, id: 'saved', name: 'Archive', description: '', file_profile_id: 'source', target_os: 'windows', mount_point: 'T:', volume_name: 'Archive', read_only: false, case_sensitive: false, attribute_ttl_seconds: 5, directory_ttl_seconds: 60, metadata_concurrency: 0, auto_start: false, created_at: '', updated_at: '2026-09-24T00:00:00Z' }
  render(<ConfigProvider theme={{ token: { motion: false } }}><MountEditor
    profile={editing ? { ...profile, development_mode: developmentMode } : undefined} temporary={temporary} busy={busy}
    environment={{ source_path_supported: sourcePath !== undefined, platform: 'windows', architecture: 'amd64', available: true, build_supported: true, dependency: 'WinFsp', message: '', free_drives: freeDrives }}
    hosts={[]} fileProfiles={fileProfiles} onClose={vi.fn()} onSubmit={submit} onError={vi.fn()}
  /></ConfigProvider>)
  fireEvent.click(screen.getByText('mounts.advanced'))
  return submit
}

describe('挂载高级选项', () => {
  it.each([
    [false, 'create', 'mounts.configuration', 'app.create'],
    [true, 'edit', 'Archive', 'app.save'],
  ] as const)('新建和编辑共用标题样式，编辑状态为 %s', (editing, mode, title, action) => {
    setup({ editing })
    expect(document.querySelector(`[data-editor-mode="${mode}"]`)).toHaveTextContent(title)
    expect(screen.getByRole('button', { name: action })).toBeEnabled()
  })

  it('临时挂载不显示自动启动选项', () => {
    setup({ temporary: true })
    expect(screen.queryByRole('switch', { name: 'mounts.autoStart' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'mounts.start' })).toBeEnabled()
  })

  it('优先选择文件连接，并按连接名称生成符合限制的配置名', async () => {
    setup({ editing: false, fileProfiles: [fileSource] })
    const source = screen.getByRole('combobox', { name: 'mounts.source' })
    const name = screen.getByRole('textbox', { name: 'mounts.name' })
    expect(source.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.mouseDown(source)
    fireEvent.click(await screen.findByText('Project / Docs · SFTP'))
    expect(name).toHaveValue('Termous - Project Docs')
  })

  it('手动修改配置名后切换文件连接不会覆盖输入', async () => {
    setup({ editing: false, fileProfiles: [fileSource, { ...fileSource, id: 'other', name: 'Archive' }] })
    const source = screen.getByRole('combobox', { name: 'mounts.source' })
    const name = screen.getByRole('textbox', { name: 'mounts.name' })
    fireEvent.mouseDown(source)
    fireEvent.click(await screen.findByText('Project / Docs · SFTP'))
    fireEvent.change(name, { target: { value: 'My mount' } })
    fireEvent.mouseDown(source)
    fireEvent.click(await screen.findByText('Archive · SFTP'))
    expect(name).toHaveValue('My mount')
  })

  it('盘符菜单只显示环境报告的空闲盘符', async () => {
    setup({ freeDrives: ['G:', 'H:'] })
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'mounts.drive' }))
    await screen.findByRole('option', { name: 'G:' })
    expect(Array.from(document.querySelectorAll('.ant-select-item-option-content'), (item) => item.textContent)).toEqual(['G:', 'H:'])
  })

  it('提交中不允许取消弹窗', () => {
    setup({ busy: true })
    expect(screen.getByRole('button', { name: 'app.cancel' })).toBeDisabled()
  })

  it('关闭已保存的开发模式时显式提交关闭状态并保留缓存参数', async () => {
    const submit = setup({ developmentMode: true })
    const mode = screen.getByRole('switch', { name: 'mounts.developmentMode' })
    expect(mode).toBeChecked()
    fireEvent.click(mode)
    fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
    await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      development_mode: false, directory_ttl_seconds: 60, attribute_ttl_seconds: 5,
    })))
  })

  it.each([false, true])('保存目录缓存与并发选项，临时模式为 %s', async (temporary) => {
    const submit = setup({ temporary })
    const mode = screen.getByRole('switch', { name: 'mounts.developmentMode' })
    expect(mode).not.toBeChecked()
    fireEvent.click(mode)
    expect(await screen.findByText('mounts.developmentActive')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'mounts.directoryCache' }), { target: { value: '7' } })
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'mounts.metadataConcurrency' }))
    fireEvent.click(await screen.findByText('mounts.concurrentRequests 2'))
    fireEvent.click(screen.getByRole('button', { name: temporary ? 'mounts.start' : 'app.save' }))
    await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({ development_mode: true, directory_ttl_seconds: 7, metadata_concurrency: 2, attribute_ttl_seconds: 5 })))
    expect(screen.getByText('mounts.directoryCacheHint')).toBeInTheDocument()
  })

  it('清空缓存时间时阻止提交并显示范围', async () => {
    const submit = setup()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'mounts.directoryCache' }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
    await screen.findByText('mounts.directoryCacheRange')
    expect(submit).not.toHaveBeenCalled()
  })
  it('卷名称含后端禁止的字符时阻止提交', async () => {
    const submit = setup()
    fireEvent.change(screen.getByRole('textbox', { name: 'mounts.volume' }), { target: { value: 'Project,Docs' } })
    fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
    await screen.findByText('mounts.volumeInvalid')
    expect(submit).not.toHaveBeenCalled()
  })
  it('中文说明超过后端的字节限制时阻止提交', async () => {
    const submit = setup()
    fireEvent.change(screen.getByRole('textbox', { name: 'mounts.description' }), { target: { value: '中'.repeat(342) } })
    fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
    await screen.findByText('mounts.descriptionTooLong')
    expect(submit).not.toHaveBeenCalled()
  })
})

it('远程目录与本机位置分别提交，阻止越界路径', async () => {
  const submit = setup({ fileProfiles: [fileSource], sourcePath: '/home/数据' })
  const remote = screen.getByRole('textbox', { name: 'mounts.sourceDirectory' })
  expect(remote).toHaveValue('/home/数据')
  fireEvent.change(remote, { target: { value: '/home/../etc' } })
  fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
  await screen.findByText('mounts.states.source_invalid')
  expect(submit).not.toHaveBeenCalled()
  fireEvent.change(remote, { target: { value: '/home/项目' } })
  fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
  await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({ source_path: '/home/项目', mount_point: 'T:' })))
})

it('已有子目录的挂载更换文件连接后必须明确选择目录，不能自动扩大为根目录', async () => {
  const submit = setup({ fileProfiles: [fileSource, { ...fileSource, id: 'other', name: 'Other' }], sourcePath: '/home/data' })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'mounts.source' }))
  fireEvent.click(await screen.findByText('Other · SFTP'))
  const remote = screen.getByRole('textbox', { name: 'mounts.sourceDirectory' })
  expect(remote).toHaveValue('')
  const save = screen.getByRole('button', { name: 'app.save' })
  fireEvent.click(save)
  await screen.findByText('mounts.confirmSourceDirectory')
  expect(submit).not.toHaveBeenCalled()
  fireEvent.change(remote, { target: { value: '/' } })
  fireEvent.click(save)
  await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({ file_profile_id: 'other', source_path: '/' })))
})
