import { desktopStartupCapability } from '@termous/remote-protocol/desktop'
import { isTransientRemoteReadError, RemoteError, retryRemoteRead, type RemoteClient } from '#entities/remote-control'

export async function createWorkbenchSession(client: RemoteClient, profileId: string, kind: 'ssh' | 'files' | 'desktop', current: () => boolean) {
  const operationId = crypto.randomUUID()
  try {
    return await client.request({ operation: { case: 'createSession', value: { operationId, profileId, kind, columns: 100, rows: 30 } } })
  } catch (reason) {
    // 仅按原操作号对账，不能从目录猜测同配置会话，也不能重复创建。
    const uncertain = reason instanceof RemoteError && (reason.uncertain || reason.code === 'remote_operation_uncertain')
    if (kind !== 'desktop' || !client.connection.capabilities?.includes(desktopStartupCapability) ||
        !uncertain && !isTransientRemoteReadError(reason)) throw reason
    const found = await retryRemoteRead(async () => {
      if (!current()) throw new RemoteError('remote_disconnected')
      try {
        return await client.request({ operation: { case: 'desktop', value: { action: 'created_status', previousOperationId: operationId, profileId } } })
      } catch (error) {
        if (error instanceof RemoteError && error.code === 'remote_operation_uncertain') throw new RemoteError('remote_request_timeout', true)
        throw error
      }
    })
    if (found.result.case !== 'session' || !found.result.value.id ||
        found.result.value.kind !== kind || found.result.value.profileId !== profileId) throw reason
    return found
  }
}
