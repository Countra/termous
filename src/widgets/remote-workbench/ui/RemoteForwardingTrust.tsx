import { useEffect, useState } from 'react'
import { Button, Modal, Space, Spin } from 'antd'
import type { ForwardingInstance } from '@termous/remote-protocol/forwarding'
import { RemoteError, type HostKeyChallenge, type RemoteClient } from '#entities/remote-control'
import { RemoteFeedback, remoteErrorText, type RemoteCopy } from '#features/remote-control'
import { forwardingRequest, type ForwardingAction } from '../model/forwarding'

export function RemoteForwardingTrust({ client, task, copy, busy, disabled, close, run }: {
  client: RemoteClient; task: ForwardingInstance; copy: RemoteCopy; busy: boolean; disabled: boolean
  close(): void; run(action: ForwardingAction): Promise<boolean>
}) {
  const [key, setKey] = useState<HostKeyChallenge>()
  const [error, setError] = useState<unknown>()
  const instanceId = task.id
  const challengeId = task.hostKeyChallengeId
  useEffect(() => {
    let active = true
    void forwardingRequest(client, { case: 'hostKey', value: { instanceId, challengeId } }).then(response => {
      if (response.result.case !== 'hostKey') throw new RemoteError('remote_invalid')
      if (active) setKey(response.result.value)
    }).catch(reason => { if (active) setError(reason) })
    return () => { active = false }
  }, [client, instanceId, challengeId])
  const decide = async (decision: string) => {
    if (!key) return
    if (await run({ case: 'hostKey', value: { instanceId, challengeId, decision, fingerprint: key.fingerprint } })) close()
  }
  return <Modal open centered title={copy.trustTitle} onCancel={close}
    footer={key ? <Space>
      <Button disabled={busy || disabled} onClick={() => void decide('reject')}>{copy.reject}</Button>
      <Button type="primary" danger={key.reason === 'changed'} loading={busy} disabled={disabled}
        onClick={() => void decide(key.reason === 'changed' ? 'replace' : 'trust')}>{key.reason === 'changed' ? copy.replace : copy.trust}</Button>
    </Space> : null}>
    {key ? <Space orientation="vertical">
      <strong>{key.host}:{key.port}</strong><span>{key.algorithm}</span><code>{key.fingerprint}</code>
      {key.previousFingerprint && <span>{copy.previousKey} <code>{key.previousFingerprint}</code></span>}
    </Space> : error ? <RemoteFeedback message={remoteErrorText(copy, error)} /> : <Spin />}
  </Modal>
}
