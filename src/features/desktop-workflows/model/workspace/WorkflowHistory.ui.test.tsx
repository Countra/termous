import { expect, it, vi } from 'vitest'
import type { Definition, WorkflowGateway } from '#entities/desktop-workflow'
import { WorkflowController } from './WorkflowController'

function fixture() {
  const definition: Definition = { schema_version: 2, parameters: [], steps: [] }
  const gateway = {
    get: vi.fn(async (id: string) => ({ script: { id, name: id, revision: 2, description: '', tags: [], created_at: '', updated_at: '' },
      version: { script_id: id, number: 2, definition, created_at: '' } })),
    versionHistory: vi.fn(async () => ({ current: { number: 2 }, items: [{ number: 1 }], history_count: 1, protected_count: 0, history_limit: 50 })),
    version: vi.fn(async (id: string, number: number) => ({ script_id: id, number, name: id, definition, created_at: '' })),
    remove: vi.fn(async () => {}),
  } as unknown as WorkflowGateway
  return { controller: new WorkflowController(gateway), gateway }
}

it.each(['create', 'load', 'copy', 'remove'] as const)('%s 切换编辑上下文后不保留原流程的版本列表', async action => {
  const { controller } = fixture()
  try {
    await controller.actions.load('first')
    await controller.actions.history()
    expect(controller.getSnapshot().state.history?.detail?.script_id).toBe('first')
    if (action === 'create') controller.actions.create('新建流程')
    if (action === 'load') await controller.actions.load('second')
    if (action === 'copy') controller.actions.copy('流程副本')
    if (action === 'remove') await controller.actions.remove()
    expect(controller.getSnapshot().state.history).toBeUndefined()
    if (action === 'load') {
      await controller.actions.history()
      expect(controller.getSnapshot().state.history?.detail?.script_id).toBe('second')
    }
  } finally { controller.dispose() }
})

it('恢复后的重载保护读取期间的草稿修改，确认后可重新载入已保存版本', async () => {
  const { controller, gateway } = fixture()
  const { actions } = controller
  try {
    await actions.load('script')
    const original = await gateway.get('script')
    const restored = { script: { ...original.script, revision: 3, name: '已恢复' }, version: { ...original.version, number: 3 } }
    gateway.restore = vi.fn().mockResolvedValue(restored.script)
    await actions.history()
    const id = controller.getSnapshot().state.history!.id
    await actions.historyCommand({ kind: 'select', id, version: 1 })

    let finish!: (value: typeof restored) => void
    vi.mocked(gateway.get).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const restore = actions.historyCommand({ kind: 'restore', id, revision: 2, version: 1 })
    await vi.waitFor(() => expect(finish).toBeDefined())
    actions.change({ name: '重载期间的新草稿' })
    finish(restored)
    await restore
    expect(controller.getSnapshot().state).toMatchObject({ dirty: true, draft: { name: '重载期间的新草稿' }, history: { reloadRequired: true } })

    vi.mocked(gateway.get).mockResolvedValueOnce(restored)
    await actions.historyCommand({ kind: 'reload', id })
    expect(controller.getSnapshot().state).toMatchObject({ dirty: false, draft: { name: '已恢复', script: { revision: 3 } } })
    expect(controller.getSnapshot().state.history).toBeUndefined()
    expect(gateway.restore).toHaveBeenCalledOnce()
  } finally { controller.dispose() }
})
