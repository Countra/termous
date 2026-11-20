import { TermousApiTransport } from '#shared/api'
import { decodeInboxSnapshot, decodeInboxOperation, type InboxCommand, type InboxGateway, type InboxSnapshot } from '#common/coding-workbench'

const root = '/api/v1/coding-workbench'
export class CodingWorkbenchClient extends TermousApiTransport implements InboxGateway {
  async inbox(generation: string, signal?: AbortSignal): Promise<InboxSnapshot> {
    return decodeInboxSnapshot(await this.request(root + '?' + new URLSearchParams({ generation }), { signal }))
  }
  async submit(generation: string, host: string, operation_id: string, kind: 'task' | 'decision' | 'cancel', command?: InboxCommand) {
    return decodeInboxOperation(await this.request(root + '/commands', { method: 'POST', body: { generation, host, operation_id, kind, command }, timeoutMs: 30000 }))
  }
}
