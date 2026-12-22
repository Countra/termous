import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Modal } from 'antd'
import { desktopStartupCapability, type DesktopChallenge } from '@termous/remote-protocol/desktop'
import { isTransientRemoteReadError, RemoteError, type RemoteClient, type Session } from '#entities/remote-control'
import { type DesktopCopy, desktopRetryAllowed, desktopTargetError } from '../../model/desktopCopy'
import { RemoteConnectionPanel, RemoteFailureDetails } from '../RemoteConnectionPanel'
import styles from '../RemoteDesktop.module.scss'

interface Props {
  client: RemoteClient
  session: Session
  changed(): void
  copy: DesktopCopy
  zh: boolean
  container(): HTMLElement
  onCancel(): void
  onFailureChange(failed: boolean): void
}

// 路由可能先等待跳板机验证，再产生首个有效桌面代次。此处不能提前发起媒体加入。
export function DesktopRouteWait({ client, session, changed, copy, zh, container, onCancel, onFailureChange }: Props) {
  const { id, generation, hostKeyChallengeId } = session
  const [challenge, setChallenge] = useState<DesktopChallenge>()
  const [error, setError] = useState('')
  // 仅在失败期间覆盖工具栏的连接状态，重试或切换验证请求时在绘制前恢复。
  useLayoutEffect(() => {
    if (!error) return
    onFailureChange(true)
    return () => onFailureChange(false)
  }, [error, onFailureChange])
  const [submitting, setSubmitting] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const refresh = useRef(changed)
  refresh.current = changed
  const notified = useRef(false)
  const live = useRef(false)
  const decided = useRef('')
  const supported = client.connection?.capabilities?.includes(desktopStartupCapability)
  useEffect(() => {
    let current = true, delay = 300
    live.current = true
    let timer: ReturnType<typeof setTimeout>
    const deadline = performance.now() + 120_000
    // 工作台定期同步完整清单。这里只额外触发一次，避免连续快查取消仍在途的清单请求。
    const updated = () => {
      if (notified.current) return
      notified.current = true
      refresh.current()
    }
    const check = async () => {
      if (!current) return
      if (performance.now() >= deadline) { setError('desktop_prepare_timeout'); return }
      try {
        if (hostKeyChallengeId && supported && !decided.current) {
          const { challenge: pending } = await client.desktop({ action: 'route_challenge', sessionId: id, connectionGeneration: generation })
          if (!current) return
          if (pending?.kind === 'host_key' && pending.id === hostKeyChallengeId && pending.fingerprint) {
            const expires = pending.expiresUnixMs ? Number(pending.expiresUnixMs) - Date.now() : 90_000
            if (expires <= 0) { setError('remote_challenge_changed'); updated(); return }
            setChallenge(pending)
            timer = setTimeout(() => {
              if (!decided.current) { setChallenge(undefined); setError('desktop_prepare_timeout') }
            }, Math.min(90_000, expires, deadline - performance.now()))
            return
          }
          updated()
        } else {
          const result = await client.request({ operation: { case: 'session', value: { action: 'read', sessionId: id, generation } } })
          if (!current) return
          const state = result.result.case === 'session' ? result.result.value : undefined
          if (state?.id !== id || state.generation !== generation || state.hostKeyChallengeId !== hostKeyChallengeId || ['failed', 'closed', 'stopping'].includes(state.state)) {
            updated()
          }
        }
      } catch (reason) {
        if (!current) return
        if (reason instanceof RemoteError && ['remote_resource_changed', 'remote_challenge_changed'].includes(reason.code)) updated()
        else if (!isTransientRemoteReadError(reason)) {
          setError(reason instanceof RemoteError ? reason.code : 'desktop_target_failed')
          return
        }
      }
      timer = setTimeout(check, delay)
      delay = Math.min(2_000, delay * 2)
    }
    setError('')
    void check()
    return () => { current = live.current = false; clearTimeout(timer) }
  }, [client, id, generation, hostKeyChallengeId, supported, attempt])
  const decide = async (accept: boolean) => {
    if (!challenge || decided.current || !live.current) return
    decided.current = challenge.id
    setSubmitting(true)
    try {
      await client.desktop({ action: 'route_challenge', sessionId: id, connectionGeneration: generation,
        challengeId: challenge.id, fingerprint: challenge.fingerprint, decision: accept ? 'accept_once' : 'reject' })
      if (!live.current) return
      if (accept) {
        notified.current = true
        refresh.current()
        setAttempt(value => value + 1)
      } else onCancel()
    } catch (reason) {
      if (live.current) {
        setError(reason instanceof RemoteError ? reason.code : 'desktop_target_failed')
        refresh.current()
      }
    } finally {
      if (live.current) { setChallenge(undefined); setSubmitting(false) }
    }
  }
  return <>
    <RemoteConnectionPanel state={error ? 'failed' : 'busy'}
      title={error ? copy.routeUnavailable : copy.connecting}
      message={error ? desktopTargetError(error, session.engine, copy) : hostKeyChallengeId && !decided.current ? copy.routeVerification : copy.routeWaiting}
      details={error && <RemoteFailureDetails zh={zh} code={error} />}>
      {error && desktopRetryAllowed(error) && !decided.current && <Button type="primary" onClick={() => setAttempt(value => value + 1)}>{copy.retry}</Button>}
      <Button onClick={onCancel}>{copy.cancel}</Button>
    </RemoteConnectionPanel>
    <Modal open={!!challenge} title={`SSH · ${copy.challenge}`} getContainer={container} mask={{ closable: false }} confirmLoading={submitting}
      onOk={() => void decide(true)} onCancel={() => void decide(false)} okText={copy.once} cancelText={copy.reject}>
      <div className={styles.certificate}><strong>{challenge?.host}:{challenge?.port}</strong><span>{copy.fingerprint}</span><code>{challenge?.fingerprint}</code></div>
    </Modal>
  </>
}
