import { App } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { NoteMarkdown } from './NoteMarkdown'
import cases from '../model/command-blocks.fixture.json'
import { writeClipboardText } from '#shared/clipboard'
import { NoteForwardContext, NoteForwardRuntime } from '../model/forwardRuntime'
import { serializeForwardBlock } from '../model/forwardBlocks'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))
vi.mock('#shared/clipboard', () => ({writeClipboardText: vi.fn(async () => {})}))

it('笔记只为独立转发块显示启用，确认后将任务交给应用层保留', async () => {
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
    const runtime = new NoteForwardRuntime({
      preview: async () => ({...spec, version: 'preflight', ssh_profile_name: 'Fixture', ssh_host: '127.0.0.1:22'}),
      start, receipt: vi.fn(), task: async () => ({status: 'running'}),
    })
    const openTask = vi.fn()
    const reader = () => <App><NoteForwardContext.Provider value={{runtime, remote: false, canStart: true, device: '本机', openTask}}>
      <NoteMarkdown body={example + '\n\n' + body} noteId="note_fixture" revision={2} />
    </NoteForwardContext.Provider></App>
    const {rerender} = render(reader())
    const button = await screen.findByRole('button', {name: 'notes.forward.enable'})
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    const confirmation = await screen.findByRole('dialog')
    const dialog = within(confirmation)
    expect(dialog.getByText('本机')).toBeInTheDocument()
    rerender(reader())
    expect(screen.getByRole('dialog')).toBe(confirmation)
    fireEvent.click(dialog.getByRole('button', {name: 'notes.forward.enable'}))
    fireEvent.click(await screen.findByRole('button', {name: 'notes.forward.task'}))
    expect(start).toHaveBeenCalledExactlyOnceWith(
      {note_id: 'note_fixture', revision: 2, block_digest: '0'.repeat(64)}, 'preflight', expect.any(String),
    )
    expect(openTask).toHaveBeenCalledWith('task')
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

it('输入队列拒绝后保留草稿，换代后不能确认或自动重放', async () => {
  let binding = 'first'
  const target = {id: 'session', capture: () => binding, insert: vi.fn(() => false)}
  const {rerender} = render(<App><NoteMarkdown body={'~~~sh\n  pwd  \n~~~'} revision={2} target={target} /></App>)
  fireEvent.click(screen.getByRole('button', {name: 'notes.insert'}))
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
