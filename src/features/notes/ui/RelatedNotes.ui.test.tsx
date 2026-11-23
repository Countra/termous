import { App } from 'antd'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { type NoteGateway, type Note } from '#entities/note'
import { RelatedNotes } from './RelatedNotes'
import { TermousApiError } from '#shared/api'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))

it('工作站已打开笔记时应用同步更新，取消关联后撤下命令', async () => {
  let note: Note = {id: 'a', title: 'Tasks', body: 'Old body', references: [{kind: 'host', id: 'h'}], tags: [], revision: 1, group_id: '', updated_at: '2026-11-20T10:00:00Z'}
  const api: NoteGateway = {list: async () => ({items: [note]}), get: async () => note,
    save: vi.fn(), place: vi.fn(), remove: vi.fn(), groups: vi.fn(), saveGroup: vi.fn(), removeGroup: vi.fn()}
  const props = {api, sshId: 'ssh', hostId: 'h', resources: [], forwards: [], insert: vi.fn()}
  const view = render(<App><RelatedNotes {...props} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button', {name: 'Tasks'}))
  expect(await screen.findByText('Old body')).toBeVisible()
  note = {...note, revision: 2, body: 'Updated body\n\n~~~sh\ndate\n~~~'}
  view.rerender(<App><RelatedNotes {...props} syncEpoch={1} /></App>)
  expect(await screen.findByText('Updated body')).toBeVisible()
  note = {...note, revision: 3, references: []}
  view.rerender(<App><RelatedNotes {...props} syncEpoch={2} /></App>)
  expect(await screen.findByText('notes.unlinked')).toBeVisible()
  expect(screen.queryByRole('button', {name: 'notes.insert'})).not.toBeInTheDocument()
})

it('正在编辑命令时临时读取失败和云端清空正文保留草稿，明确删除后释放', async () => {
  const note: Note = {id:'n', title:'Tools', revision:1, body:'~~~sh\npwd\nls\n~~~', group_id:'', updated_at:'', tags:[], references:[{kind:'host',id:'h'}]}
  const get = vi.fn().mockResolvedValueOnce(note).mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce({...note,body:'',revision:2}).mockRejectedValueOnce(new TermousApiError('missing','missing',404))
  const api: NoteGateway = {list: vi.fn(async () => ({items:[note]})),get,save:vi.fn(),place:vi.fn(),remove:vi.fn(),groups:vi.fn(),saveGroup:vi.fn(),removeGroup:vi.fn()}
  const props = {api, hostId:'h', resources:[], forwards:[], capture:() => 'bound',insert:vi.fn()}
  const tree = (syncEpoch: number) => <App><RelatedNotes {...props} syncEpoch={syncEpoch} /></App>
  const view = render(tree(0))
  fireEvent.click(await screen.findByRole('button',{name:'Tools'}))
  fireEvent.click(await screen.findByRole('button',{name:'notes.insert'}))
  const field = await screen.findByRole('textbox',{name:'notes.commandText'})
  fireEvent.change(field,{target:{value:'pwd'}})
  view.rerender(tree(1))
  expect(await screen.findByText('Error: timeout')).toBeInTheDocument()
  expect(field).toHaveValue('pwd')
  view.rerender(tree(2))
  expect(await screen.findByText('notes.targetChanged')).toBeInTheDocument()
  expect(field).toHaveValue('pwd')
  view.rerender(tree(3))
  await waitFor(() => expect(screen.queryByRole('textbox',{name:'notes.commandText'})).toBeNull())
})

it('填入前发现笔记已删除时立即释放旧正文，重新打开需重新读取', async () => {
  const note: Note = {id:'n', title:'Tools', revision:1, body:'~~~sh\npwd\n~~~', group_id:'', updated_at:'', tags:[], references:[{kind:'host',id:'h'}]}
  const get = vi.fn().mockResolvedValueOnce(note).mockRejectedValueOnce(new TermousApiError('missing','missing',404))
    .mockImplementationOnce(() => new Promise(() => {}))
  const api: NoteGateway = {list:async () => ({items:[note]}),get,save:vi.fn(),place:vi.fn(),remove:vi.fn(),groups:vi.fn(),saveGroup:vi.fn(),removeGroup:vi.fn()}
  const insert = vi.fn()
  render(<App><RelatedNotes api={api} hostId="h" resources={[]} forwards={[]} capture={() => 'bound'} insert={insert} syncEpoch={0} /></App>)
  fireEvent.click(await screen.findByRole('button',{name:'Tools'}))
  fireEvent.click(await screen.findByRole('button',{name:'notes.insert'}))
  await waitFor(() => expect(screen.queryByText('pwd')).toBeNull())
  expect(insert).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'notes.back'}))
  fireEvent.click(await screen.findByRole('button',{name:'Tools'}))
  expect(screen.queryByText('pwd')).toBeNull()
})
