import { App } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Activity } from 'react'
import { expect, it, vi } from 'vitest'
import { NoteMarkdown } from './NoteMarkdown'
import cases from '../model/command-blocks.fixture.json'
import { writeClipboardText } from '#shared/clipboard'
import { NoteForwardContext, NoteForwardRuntime } from '../model/forwardRuntime'
import { serializeForwardBlock } from '../model/forwardBlocks'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))
vi.mock('#shared/clipboard', () => ({writeClipboardText: vi.fn(async () => {})}))

it('笔记只为独立转发块提供启停，停止受理后跟踪实例的清理状态', async () => {
  const saved = Object.getOwnPropertyDescriptor(crypto, 'subtle')
  Object.defineProperty(crypto, 'subtle', {configurable: true, value: {
    digest: async () => new Uint8Array(32).buffer,
  }})
  try {
    const spec = {version: 1 as const, mode: 'local' as const, name: '容器后台', ssh_profile_id: 'ssh_fixture',
      bind_host: '127.0.0.1', bind_port: 8080, target_host: '127.0.0.1', target_port: 80}
    const body = serializeForwardBlock(spec)
    const example = '> ' + body.replace(/\n/g, '\n> ')
    const start = vi.fn(async (_source, _version, operation_id: string) => ({operation_id, instance_id: 'task'}))
    let status = 'running'
    const stop = vi.fn(async (instance_id: string, operation_id: string) => {
      status = 'stopping'
      return {operation_id, instance_id}
    })
    const runtime = new NoteForwardRuntime({
      preview: async () => ({...spec, version: 'preflight', ssh_profile_name: 'Fixture', ssh_host: '127.0.0.1:22'}),
      start, stop, receipt: vi.fn(), task: async () => ({status, bound_address: '[::1]:8080'}),
    })
    const openTask = vi.fn()
    const reader = (revision = 2) => <App><NoteForwardContext.Provider value={{runtime, remote: false, canWrite: true, device: '本机', openTask}}>
      <NoteMarkdown body={example + '\n\n' + body} noteId="note_fixture" revision={revision} />
    </NoteForwardContext.Provider></App>
    const {rerender} = render(reader())
    const button = await screen.findByRole('button', {name: 'notes.forward.enable'})
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    const confirmation = await screen.findByRole('dialog')
    const dialog = within(confirmation)
    expect(dialog.getByText('本机')).toBeInTheDocument()
    expect(dialog.getByText('notes.forward.local')).toBeInTheDocument()
    expect(dialog.getByText('notes.forward.deviceListener')).toBeInTheDocument()
    expect(dialog.getByText('notes.forward.sshTarget')).toBeInTheDocument()
    expect(start).not.toHaveBeenCalled()
    rerender(reader())
    expect(screen.getByRole('dialog')).toBe(confirmation)
    fireEvent.click(dialog.getByRole('button', {name: 'notes.forward.start'}))
    fireEvent.click(await screen.findByRole('button', {name: 'notes.forward.task'}))
    expect(start).toHaveBeenCalledExactlyOnceWith(
      {note_id: 'note_fixture', revision: 2, block_digest: '0'.repeat(64)}, 'preflight', expect.any(String),
    )
    expect(openTask).toHaveBeenCalledWith('task')
    expect(await screen.findByText('[::1]:8080')).toBeInTheDocument()
    rerender(reader(3))

    fireEvent.click(await screen.findByRole('button', {name: 'forwards.stopForward'}))
    const confirmStop = within(await screen.findByRole('dialog'))
    expect(confirmStop.getByText('notes.forward.confirmStop')).toBeInTheDocument()
    expect(stop).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(confirmStop.getByRole('button', {name: 'forwards.stopForward'})))
    expect(stop).toHaveBeenCalledExactlyOnceWith('task', expect.any(String))
    expect(screen.getByRole('status')).toHaveTextContent('forwards.status.stopping')
    expect(screen.queryByRole('button', {name: 'notes.forward.enable'})).not.toBeInTheDocument()

    status = 'cleanup_pending'
    await act(async () => window.dispatchEvent(new Event('focus')))
    expect(screen.getByRole('status')).toHaveTextContent('forwards.status.cleanup_pending')
    status = 'stopped'
    await act(async () => window.dispatchEvent(new Event('focus')))
    expect(screen.getByRole('status')).toHaveTextContent('forwards.status.stopped')
    expect(screen.getByRole('button', {name: 'notes.forward.enable'})).toBeEnabled()

    await act(async () => runtime.invalidate())
    fireEvent.click(screen.getByRole('button', {name: 'notes.forward.enable'}))
    await act(async () => runtime.invalidate())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(start).toHaveBeenCalledTimes(1)
  } finally {
    if (saved) Object.defineProperty(crypto, 'subtle', saved)
    else Reflect.deleteProperty(crypto, 'subtle')
  }
})

for (const fixture of cases) {
  it(fixture.name, () => {
    const {container} = render(<App><NoteMarkdown body={fixture.body} /></App>)
    expect(Array.from(container.querySelectorAll('[data-note-command] pre'), pre => pre.textContent)).toEqual(fixture.commands)
    expect(screen.queryByRole('button', {name: 'notes.insert'})).toBeNull()
    const buttons = screen.queryAllByRole('button', {name: 'notes.copy'})
    expect(buttons).toHaveLength(fixture.commands.length)
    buttons.forEach((button, i) => {
      fireEvent.click(button)
      expect(writeClipboardText).toHaveBeenLastCalledWith(fixture.commands[i])
    })
  })
}

it('复制图标悬停时显示与按钮名称一致的提示', async () => {
  render(<App><NoteMarkdown body={'~~~sh\npwd\n~~~'} /></App>)
  fireEvent.mouseEnter(screen.getByRole('button', {name: 'notes.copy'}))
  expect(await screen.findByRole('tooltip')).toHaveTextContent('notes.copy')
})

it('输入队列拒绝后保留草稿，换代后不能确认或自动重放', async () => {
  let binding = 'first'
  const target = {id: 'session', capture: () => binding, insert: vi.fn(() => false)}
  const {rerender} = render(<App><NoteMarkdown body={'~~~sh\n  pwd  \n~~~'} revision={2} target={target} /></App>)
  const insertAction = screen.getByRole('button', {name: 'notes.insert'})
  expect(insertAction.textContent).toBe('')
  fireEvent.click(insertAction)
  const modal = within(await screen.findByRole('dialog'))
  expect(modal.getByRole('textbox')).toHaveValue('  pwd  ')
  expect(modal.getByText('notes.terminalUnavailable')).toBeInTheDocument()
  binding = 'second'
  rerender(<App><NoteMarkdown body={'~~~sh\n  pwd  \n~~~'} revision={2} target={target} /></App>)
  expect(modal.getByRole('button', {name: 'notes.insert'})).toBeDisabled()
  expect(target.insert).toHaveBeenCalledExactlyOnceWith('  pwd  ', 'first')
})

it('重复点击只核验一次，未完成的校验在离开后不能填入', async () => {
  let done!: (allowed: boolean) => void
  const target = {id: 's', capture: () => 'lease', insert: vi.fn(() => true),
    verify: vi.fn(() => new Promise<boolean>(resolve => {done = resolve}))}
  const view = render(<App><NoteMarkdown body={'~~~sh\npwd\n~~~'} target={target} /></App>)
  const button = screen.getByRole('button', {name:'notes.insert'})
  fireEvent.click(button); fireEvent.click(button)
  view.unmount()
  await act(async () => done(true))
  expect(target.verify).toHaveBeenCalledTimes(1)
  expect(target.insert).not.toHaveBeenCalled()
})

it('隐藏阅读区会撤销核验，重新显示后可以立即填入', async () => {
  let finishFirst!: (allowed: boolean) => void
  const verify = vi.fn<(signal: AbortSignal) => Promise<boolean>>()
    .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve }))
    .mockResolvedValueOnce(true)
  const target = {id: 'session', capture: () => 'binding', insert: vi.fn(() => true), verify}
  const tree = (visible: boolean) => <App><Activity mode={visible ? 'visible' : 'hidden'}>
    <NoteMarkdown body={'~~~sh\npwd\n~~~'} target={target} />
  </Activity></App>
  const view = render(tree(true))
  fireEvent.click(screen.getByRole('button', {name: 'notes.insert'}))
  view.rerender(tree(false))
  expect(verify.mock.calls[0][0].aborted).toBe(true)
  view.rerender(tree(true))
  const button = screen.getByRole('button', {name: 'notes.insert'})
  expect(button).toBeEnabled()
  fireEvent.click(button)
  await waitFor(() => expect(target.insert).toHaveBeenCalledExactlyOnceWith('pwd', 'binding'))
  await act(async () => finishFirst(true))
  expect(target.insert).toHaveBeenCalledTimes(1)
})

it('临时核验失败时保留原文，只有用户重试才填入', async () => {
  const target = {id:'s', capture:() => 'lease', insert:vi.fn(() => true), verify:vi.fn().mockRejectedValueOnce(Error('timeout')).mockResolvedValue(true)}
  render(<App><NoteMarkdown body={'~~~sh\npwd\n~~~'} target={target} /></App>)
  fireEvent.click(screen.getByRole('button', {name:'notes.insert'}))
  const modal = within(await screen.findByRole('dialog'))
  expect(modal.getByText('notes.verifyFailed')).toBeInTheDocument()
  expect(target.insert).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(modal.getByRole('button', {name:'notes.insert'})))
  expect(target.insert).toHaveBeenCalledTimes(1)
})
