import { App } from 'antd'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { NoteMarkdown } from './NoteMarkdown'
import cases from '../model/command-blocks.fixture.json'
import { writeClipboardText } from '#shared/clipboard'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))
vi.mock('#shared/clipboard', () => ({writeClipboardText: vi.fn(async () => {})}))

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
