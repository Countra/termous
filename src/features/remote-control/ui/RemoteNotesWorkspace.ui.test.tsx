import {App} from 'antd'
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {RemoteError, type RemoteClient} from '#entities/remote-control'
import {remoteCopy} from '../model/copy'
import {RemoteNotesWorkspace} from './RemoteNotesWorkspace'

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}))
const copy = remoteCopy('en-US')
const catalogWidthKey = 'termous.remote-notes.catalog-width.v1'

afterEach(() => localStorage.removeItem(catalogWidthKey))

function fixture(multiple = false) {
  let revision = 1, version = 1, forbidden = false
  let nextRead: Promise<void> | undefined
  let notify: ((event: {type: string}) => void) | undefined
  const request = vi.fn(async ({operation}) => {
    const action = operation.value.action
    if (action.case === 'list') {
      const items = forbidden ? [] : [{id:'n',title:'Runbook',group:'Release',tags:['deploy','staging']}]
      if (multiple && !forbidden) items.push({id:'other',title:'Other note',group:'',tags:[]})
      return {result:{case:'notes',value:{result:{case:'page',value:{items, nextOffset:0}}}}}
    }
    if (forbidden) throw new RemoteError('remote_resource_forbidden')
    const id = action.value.id
    const doc = {id, title: id === 'n' ? 'Runbook' : 'Other note', revision, body:'~~~sh\npwd\nls\n~~~', addresses:['127.0.0.1:' + version]}
    const data = new TextEncoder().encode(JSON.stringify(doc))
    const wait = nextRead
    nextRead = undefined
    if (wait) await wait
    return {result:{case:'notes',value:{result:{case:'chunk',value:{data,offset:0,total:data.length,version:String(version).repeat(64)}}}}}
  })
  const client = {connection:{id:'c'}, request, onEvent: (listener: NonNullable<typeof notify>) => {
    notify = listener
    return () => { notify = undefined }
  }} as unknown as RemoteClient
  const insert = vi.fn<() => boolean | 'queue_full'>(() => 'queue_full')
  const view = render(<App><RemoteNotesWorkspace client={client} copy={copy} capture={() => 'binding'} onInsert={insert} /></App>)
  async function open() {
    fireEvent.click(await screen.findByRole('button', {name:'Runbook'}))
    fireEvent.click(await screen.findByRole('button', {name:'notes.insert'}))
    const field = await screen.findByRole('textbox', {name:'notes.commandText'})
    fireEvent.change(field, {target:{value:'pwd'}})
    return within(field.closest('[role=dialog]') as HTMLElement)
  }
  function holdRead() {
    let release!: () => void
    nextRead = new Promise<void>(resolve => { release = resolve })
    return release
  }
  return {open, insert, request, view, holdRead, invalidate: () => notify?.({type:'notes_invalidated'}),
    addressChanged:() => {version++}, edit:() => {version++; revision++}, revoke:() => {forbidden = true}}
}
it('目录从摘要展示分组与标签，选中前不加载正文', async () => {
  const f = fixture()
  const row = await screen.findByRole('button', {name: 'Runbook'})
  expect(row).toHaveTextContent('Release · #deploy · #staging')
  expect(f.request.mock.calls.map(([input]) => input.operation.value.action.case)).toEqual(['list'])
  expect(row).not.toHaveAttribute('aria-current')
  fireEvent.click(row)
  await screen.findByRole('heading', {name: 'Runbook'})
  expect(row).toHaveAttribute('aria-current', 'true')
})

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
  fireEvent.click(await screen.findByRole('button', {name:'Runbook'}))
  expect(await screen.findByRole('heading', {name:'Runbook'})).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', {name:copy.backToNotes}))
  const entry = await screen.findByRole('button', {name:'Runbook'})
  f.request.mockImplementationOnce(() => new Promise(() => {}))
  fireEvent.click(entry)
  expect(screen.queryByRole('heading', {name:'Runbook'})).toBeNull()
  expect(screen.queryByRole('button', {name:'notes.insert'})).toBeNull()
})

it('快速切回上一条笔记时等待宿主重新授权，忽略另一条笔记的迟到响应', async () => {
  const f = fixture(true)
  const first = await screen.findByRole('button', {name: 'Runbook'})
  fireEvent.click(first)
  await screen.findByRole('heading', {name: 'Runbook'})

  const releaseOther = f.holdRead()
  fireEvent.click(screen.getByRole('button', {name: 'Other note'}))
  const releaseFirst = f.holdRead()
  fireEvent.click(first)
  expect(screen.queryByRole('heading', {name: 'Runbook'})).toBeNull()
  await act(async () => releaseOther())
  expect(screen.queryByRole('heading', {name: 'Other note'})).toBeNull()
  await act(async () => releaseFirst())
  expect(await screen.findByRole('heading', {name: 'Runbook'})).toBeVisible()
})

it('窗口重新聚焦时继续等待用户已提交的正文核验', async () => {
  const f = fixture()
  const modal = await f.open()
  const release = f.holdRead()
  f.insert.mockReturnValue(true)
  fireEvent.click(modal.getByRole('button', {name:'notes.insert'}))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await act(async () => release())
  expect(f.insert).toHaveBeenCalledExactlyOnceWith('pwd', 'binding')
})

it('撤权通知清除正文与确认框并丢弃迟到的读取响应', async () => {
  const f = fixture()
  const modal = await f.open()
  const release = f.holdRead()
  fireEvent.click(modal.getByRole('button', {name:'notes.insert'}))
  f.revoke()
  await act(async () => f.invalidate())
  expect(screen.queryByRole('heading', {name:'Runbook'})).toBeNull()
  expect(screen.queryByRole('textbox', {name:'notes.commandText'})).toBeNull()
  await act(async () => release())
  expect(screen.queryByRole('heading', {name:'Runbook'})).toBeNull()
  expect(f.insert).not.toHaveBeenCalled()
})

it('可拖动目录宽度，窗口收窄时为正文保留空间并记住已保存宽度', async () => {
  fixture()
  await screen.findByRole('button', {name: 'Runbook'})
  const browser = screen.getByRole('complementary', {name: copy.noteList}).parentElement!.parentElement!
  let width = 900
  Object.defineProperty(browser, 'clientWidth', {get: () => width})
  fireEvent.resize(window)

  const separator = () => screen.getByRole('separator', {name: 'app.resizeSidebar'})
  expect(separator()).toHaveAttribute('aria-valuenow', '208')
  fireEvent.pointerDown(separator(), {button: 0, pointerId: 1, clientX: 208})
  fireEvent.pointerMove(window, {pointerId: 1, clientX: 302})
  fireEvent.pointerUp(window, {pointerId: 1})
  expect(separator()).toHaveAttribute('aria-valuenow', '302')
  expect(browser.style.getPropertyValue('--workspace-sidebar-width')).toBe('302px')

  width = 650
  fireEvent.resize(window)
  expect(separator()).toHaveAttribute('aria-valuenow', '230')
  expect(localStorage.getItem(catalogWidthKey)).toBe('302')
  width = 600
  fireEvent.resize(window)
  expect(browser).toHaveAttribute('data-layout', 'compact')
  expect(screen.queryByRole('separator')).not.toBeInTheDocument()

  width = 900
  fireEvent.resize(window)
  expect(separator()).toHaveAttribute('aria-valuenow', '302')
  fireEvent.doubleClick(separator())
  expect(separator()).toHaveAttribute('aria-valuenow', '208')
})
