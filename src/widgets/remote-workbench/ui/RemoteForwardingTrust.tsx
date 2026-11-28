import { useEffect, useState } from 'react'
import { Button, Modal, Spin } from 'antd'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import type { ForwardingInstance } from '@termous/remote-protocol/forwarding'
import { RemoteError, type HostKeyChallenge, type RemoteClient } from '#entities/remote-control'
import { RemoteFeedback, remoteErrorText, type RemoteCopy } from '#features/remote-control'
import { modalSurfaceStyles } from '#shared/ui'
import { endpoint, forwardingRequest, type ForwardingAction } from '../model/forwarding'
import workbenchStyles from './RemoteForwarding.module.scss'
import styles from './RemoteForwardingPanel.module.scss'

export function RemoteForwardingTrust({ client, task, copy, busy, disabled, operationMessage, onDismissPending, close, run }: {
  client: RemoteClient; task: ForwardingInstance; copy: RemoteCopy; busy: boolean; disabled: boolean
  operationMessage?: string; onDismissPending?(): void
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
  const TrustIcon = key?.reason === 'changed' ? ShieldAlert : ShieldCheck
  return <Modal open centered title={<div className={styles['panel-title']}><TrustIcon size={18} aria-hidden="true" />{copy.trustTitle}</div>}
    onCancel={close} rootClassName={modalSurfaceStyles.root}
    closable={!busy} mask={{ closable: !busy }} keyboard={!busy} footer={key ? <div className={styles['editor-actions']}>
      <Button disabled={busy || disabled} onClick={() => void decide('reject')}>{copy.reject}</Button>
      <Button type="primary" danger={key.reason === 'changed'} loading={busy} disabled={disabled}
        onClick={() => void decide(key.reason === 'changed' ? 'replace' : 'trust')}>{key.reason === 'changed' ? copy.replace : copy.trust}</Button>
    </div> : null}>
    {key ? <div className={styles['trust-body']}>
      <div className={styles['trust-host']}><strong>{endpoint(key.host, key.port)}</strong><span>{key.algorithm}</span></div>
      <dl className={styles.fingerprints}>
        <div><dt>{copy.fingerprint}</dt><dd><code>{key.fingerprint}</code></dd></div>
        {key.previousFingerprint && <div><dt>{copy.previousKey}</dt><dd><code>{key.previousFingerprint}</code></dd></div>}
      </dl>
      {operationMessage && <RemoteFeedback tone={onDismissPending ? 'info' : 'warning'} message={operationMessage} onClose={onDismissPending} closeLabel={copy.close} />}
    </div> : error ? <RemoteFeedback message={remoteErrorText(copy, error)} /> : <div className={workbenchStyles['loading-state']}><Spin size="small" /></div>}
  </Modal>
}
