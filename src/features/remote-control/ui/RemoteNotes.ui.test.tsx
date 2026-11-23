import {App} from 'antd'
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {expect, it, vi} from 'vitest'
import {RemoteError, type RemoteClient} from '#entities/remote-control'
import {remoteCopy} from '../model/copy'
import {RemoteNotes} from './RemoteNotes'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))
const copy = remoteCopy('en-US')

function fixture() {
  let revision = 1, version = 1, forbidden = false
  const request = vi.fn(async ({operation}) => {
    const action = operation.value.action
    if (action.case === 'list') return {result:{case:'notes',value:{result:{case:'page',value:{items:[{id:'n',title:'Runbook',group:'',tags:[]}], nextOffset:0}}}}}
    if (forbidden) throw new RemoteError('remote_resource_forbidden')
    const doc = {id:'n', title:'Runbook', revision, body:'~~~sh\npwd\nls\n~~~', addresses:['127.0.0.1:' + version]}
    const data = new TextEncoder().encode(JSON.stringify(doc))
    return {result:{case:'notes',value:{result:{case:'chunk',value:{data,offset:0,total:data.length,version:String(version).repeat(64)}}}}}
  })
  const client = {connection:{id:'c'},request,onEvent:() => () => {}} as unknown as RemoteClient
  const insert = vi.fn<() => boolean | 'queue_full'>(() => 'queue_full')
  const view = render(<App><RemoteNotes client={client} copy={copy} capture={() => 'binding'} onInsert={insert} /></App>)
  async function open() {
    fireEvent.click(screen.getByRole('button', {name:copy.notes}))
    fireEvent.click(await screen.findByRole('button', {name:'Runbook'}))
    fireEvent.click(await screen.findByRole('button', {name:'notes.insert'}))
    const field = await screen.findByRole('textbox', {name:'notes.commandText'})
    fireEvent.change(field, {target:{value:'pwd'}})
    return within(field.closest('[role=dialog]') as HTMLElement)
  }
  return {open, insert, request, view, addressChanged:() => {version++}, edit:() => {version++; revision++}, revoke:() => {forbidden = true}}
}
it('忽略旧宿主附带的地址，确认时仍重新核验正文', async () => {
  const f = fixture()
  const modal = await f.open()
  expect(screen.queryByText('127.0.0.1:1')).toBeNull()
  f.addressChanged()
  fireEvent.click(modal.getByRole('button', {name:'notes.insert'}))
  await waitFor(() => expect(f.insert).toHaveBeenCalledTimes(1))
  expect(await modal.findByText('notes.queueFull')).toBeInTheDocument()
  expect(modal.getByRole('textbox')).toHaveValue('pwd')
  f.insert.mockReturnValue(true)
  fireEvent.click(modal.getByRole('button', {name:'notes.insert'}))
  await waitFor(() => expect(screen.queryByRole('textbox', {name:'notes.commandText'})).toBeNull())
  expect(f.insert.mock.calls).toEqual([['pwd', 'binding'], ['pwd', 'binding']])
})
it('正文已变更时保留过期草稿并阻止发送', async () => {
  const f = fixture()
  const modal = await f.open()
  f.edit()
  fireEvent.click(modal.getByRole('button', {name:'notes.insert'}))
  await waitFor(() => expect(modal.getByRole('button', {name:'notes.insert'})).toBeDisabled())
  expect(modal.getByRole('textbox')).toHaveValue('pwd')
  expect(f.insert).not.toHaveBeenCalled()
})
it('主机已撤权时，确认前清理正文与草稿', async () => {
  const f = fixture()
  const modal = await f.open()
  f.revoke()
  fireEvent.click(modal.getByRole('button', {name:'notes.insert'}))
  await waitFor(() => expect(screen.queryByRole('textbox', {name:'notes.commandText'})).toBeNull())
  expect(f.insert).not.toHaveBeenCalled()
})

it('退出正文后再次打开，只在主机重新授权读取后展示内容', async () => {
  const f = fixture()
  fireEvent.click(screen.getByRole('button', {name:copy.notes}))
  fireEvent.click(await screen.findByRole('button', {name:'Runbook'}))
  expect(await screen.findByRole('heading', {name:'Runbook'})).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name:copy.notes}))
  const entry = await screen.findByRole('button', {name:'Runbook'})
  f.request.mockImplementationOnce(() => new Promise(() => {}))
  fireEvent.click(entry)
  expect(screen.queryByRole('heading', {name:'Runbook'})).toBeNull()
  expect(screen.queryByRole('button', {name:'notes.insert'})).toBeNull()
})
