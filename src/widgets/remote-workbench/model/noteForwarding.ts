import {NoteForwardRuntime, type NoteForwardSource} from '#entities/note'
import {RemoteError, type RemoteClient} from '#entities/remote-control'
import {forwardingInstance, forwardingMode, forwardingRequest, readForwardingReceipt, type ForwardingAction} from './forwarding'

export const noteForwardingCapability = 'notes-forwarding-v1'

export function remoteNoteForwarding(client: RemoteClient) {
  const source = (value: NoteForwardSource) => ({
    noteId: value.note_id, revision: BigInt(value.revision), blockDigest: value.block_digest,
  })
  const receipt = async (action: ForwardingAction, id: string) => {
    const value = await readForwardingReceipt(client, action, id)
    return {operation_id: value.operationId, instance_id: value.resourceId || undefined, error_code: value.errorCode || undefined}
  }
  return new NoteForwardRuntime({
    preview: async input => {
      const response = await forwardingRequest(client, {case: 'previewNoteTemporary', value: source(input)})
      if (response.result.case !== 'forwarding' || response.result.value.result.case !== 'notePreview') throw new RemoteError('remote_invalid')
      const preview = response.result.value.result.value
      const config = preview.config
      if (!preview.version || !config) throw new RemoteError('remote_invalid')
      return {
        version: preview.version, name: config.name, mode: forwardingMode(config.mode),
        ssh_profile_id: config.sshProfileId, ssh_profile_name: preview.sshProfileName, ssh_host: preview.sshHost,
        bind_host: config.bindHost, bind_port: config.bindPort, target_host: config.targetHost, target_port: config.targetPort,
        scheme: preview.scheme === 'http' || preview.scheme === 'https' ? preview.scheme : undefined, path: preview.path,
      }
    },
    start: (input, previewVersion, id) => receipt({case: 'startNoteTemporary', value: {source: source(input), previewVersion}}, id),
    receipt: id => receipt({case: 'receipt', value: {id}}, id),
    task: async id => {
      const value = await forwardingInstance(client, id)
      return {status: value.status, bound_address: value.boundAddress, error_code: value.errorCode}
    },
  })
}
