import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { RemotePolicyEditor } from '#common/contracts'
import { remoteCopy } from '../model/copy'
import { RemoteCodingAccess } from './RemoteCodingAccess'

const copy = remoteCopy('en-US')
const view: RemotePolicyEditor = {
  hosts: [], desktops: [], policy: { enabled: true, access_mode: 'custom', revision: 4, hosts: [], directories: [] },
  coding_devices: [{ id: 'phone', name: 'Phone', status: 'online' }, { id: 'pad', name: 'Tablet', status: 'offline' }],
  coding_projects: [{ id: 'one', name: 'First' }, { id: 'two', name: 'Second' }]
}

function panel(data: RemotePolicyEditor) {
  const change = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}><RemoteCodingAccess view={data} copy={copy} change={change} disabled={false} /></ConfigProvider>)
  return change
}
test('完全控制列出可信设备的在线、离线与未知状态，设备无名称时显示其 ID', () => {
  panel({ ...view, coding_devices: [...view.coding_devices!, { id: 'laptop', name: '', status: 'unknown' }], policy: { ...view.policy, access_mode: 'full' } })
  expect(screen.getByText(copy.codingFull)).toBeVisible()
  expect(screen.getByText('Projects · 2')).toBeVisible()
  const rows = screen.getAllByRole('listitem')
  expect(rows.map(row => row.textContent)).toEqual(['PhoneOnline', 'TabletOffline', 'laptopStatus unknown'])
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

test('设备与项目分别全选筛选结果，取消当前结果保留其他选择，空结果不可全选', async () => {
  const change = panel({ ...view,
    coding_devices: [...view.coding_devices!, { id: 'lab-a', name: 'Lab A', status: 'online' }, { id: 'lab-b', name: 'Lab B', status: 'offline' }],
    coding_projects: [...view.coding_projects!, { id: 'api-a', name: 'API A' }, { id: 'api-b', name: 'API B' }]
  })
  const user = userEvent.setup()
  async function select(field: string, single: string, filter: string) {
    const input = screen.getByRole('combobox', { name: field })
    await user.click(input)
    await user.click(screen.getByTitle(single))
    await user.type(input, filter)
    await user.click(screen.getByRole('checkbox', { name: field + ' · ' + copy.selectHostResults }))
    await user.click(input)
    await user.type(input, ' B')
    await user.click(screen.getByRole('checkbox', { name: field + ' · ' + copy.clearHostResults }))
    await user.click(input)
    await user.clear(input)
    await user.type(input, 'unmatched')
    expect(screen.getByRole('checkbox', { name: field + ' · ' + copy.selectHostResults })).toBeDisabled()
    await user.keyboard('{Escape}')
  }
  await select(copy.codingDevices, 'Phone · Online', 'Lab')
  await select(copy.codingProjects, 'Second', 'API')
  expect(change).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: copy.codingApply }))
  expect(change).toHaveBeenCalledExactlyOnceWith({ kind: 'coding_apply', coding_selection: {
    device_ids: ['phone', 'lab-a'], project_ids: ['two', 'api-a'], role: 'view'
  } })
})
test('选择多个设备和项目后，按一次应用提交角色及完整选择', async () => {
  const change = panel(view), user = userEvent.setup()
  const device = screen.getByRole('combobox', { name: copy.codingDevices })
  await user.click(device)
  await user.click(screen.getByTitle('Phone · Online'))
  await user.click(screen.getByTitle('Tablet · Offline'))
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('combobox', { name: copy.codingProjects }))
  await user.click(screen.getByTitle('First'))
  await user.click(screen.getByTitle('Second'))
  await user.keyboard('{Escape}')
  await user.click(screen.getByText(copy.codingCollaborate))
  expect(change).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: copy.codingApply }))
  expect(change).toHaveBeenCalledExactlyOnceWith({
    kind: 'coding_apply', coding_selection: { device_ids: ['phone', 'pad'], project_ids: ['one', 'two'], role: 'collaborate' }
  })
})
test('从目录移除后的设备、项目和旧授权仍能逐条撤销', async () => {
  const change = panel({ ...view, coding_projects: null, coding_devices: [], policy: { ...view.policy,
    coding_rules: [{ id: 'rule', device_id: 'old-device', project_id: 'old-project', role: 'view' }],
    coding_grants: [{ id: 'legacy', directory_id: 'old-dir', project_id: 'other-project', device_id: 'old-device',
      engine_id: 'codex', source_id: 'source', execute: false, approve: false, inbox: true, remote: false }]
  } })
  const [first, legacy] = screen.getAllByRole('listitem')
  fireEvent.click(within(first).getByRole('button', { name: copy.codingRevoke }))
  fireEvent.click(await screen.findByRole('button', { name: 'OK' }))
  expect(change).toHaveBeenLastCalledWith({ kind: 'coding_remove', coding_selection: { device_ids: ['old-device'], project_ids: ['old-project'] } })
  fireEvent.click(within(legacy).getByRole('button', { name: copy.codingRevoke }))
  fireEvent.click(await screen.findByRole('button', { name: 'OK' }))
  expect(change).toHaveBeenLastCalledWith({ kind: 'coding_revoke', coding_grant: { id: 'legacy' } })
})
