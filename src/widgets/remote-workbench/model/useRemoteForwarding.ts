import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { ForwardingPage } from '@termous/remote-protocol/forwarding'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { forwardingPage, forwardingProfile, readForwardingReceipt, type ForwardingAction, type ForwardingTab } from './forwarding'

const lookupCodes = new Set(['remote_request_cancelled', 'remote_connection_unavailable', 'remote_disconnected', 'remote_recovering', 'remote_policy_changed'])
const unavailableCodes = new Set(['remote_resource_forbidden', 'remote_profile_changed'])
type PendingOperation = { id: string; action: ForwardingAction['case']; cancellation: AbortController }

export function useRemoteForwarding(
  client: RemoteClient, active: boolean, connected: boolean, kind: ForwardingTab, offset: number, policyRevision: bigint,
  onReconciled: (action: ForwardingAction['case']) => void,
) {
  const [page, setPage] = useState<ForwardingPage>()
  const [error, setError] = useState<unknown>()
  const [readError, setReadError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<PendingOperation>()
  const submitting = useRef(false)
  const writeWindow = useRef<AbortSignal | undefined>(undefined)
  const refresh = useRef<() => void>(() => undefined)

  useLayoutEffect(() => {
    if (!active || !connected) return
    const ready = new AbortController()
    writeWindow.current = ready.signal
    return () => {
      ready.abort()
      writeWindow.current = undefined
    }
  }, [client, active, connected, policyRevision])

  useEffect(() => {
    setPage(undefined)
    setError(undefined)
    setReadError(undefined)
  }, [client, kind, offset, policyRevision])

  useEffect(() => {
    if (!active || !connected) return
    let current = true
    let running = false
    let again = false
    const read = async () => {
      if (document.hidden) return
      if (running) { again = true; return }
      running = true
      try {
        const value = await forwardingPage(client, kind, offset)
        if (current) {
          setPage(value)
          setReadError(undefined)
        }
      } catch (reason) {
        if (current) {
          if (reason instanceof RemoteError && unavailableCodes.has(reason.code)) setPage(undefined)
          setReadError(reason)
        }
      } finally {
        running = false
        if (again && current) { again = false; void read() }
      }
    }
    const refreshPage = () => { void read() }
    refresh.current = refreshPage
    const stop = client.onEvent(event => {
      if (event.type === 'forwarding_changed' || event.type === 'forwarding_access_changed') refreshPage()
    })
    const timer = window.setInterval(refreshPage, 10_000)
    document.addEventListener('visibilitychange', refreshPage)
    refreshPage()
    return () => {
      current = false
      stop()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshPage)
      refresh.current = () => undefined
    }
  }, [client, active, connected, kind, offset, policyRevision])

  const reconciled = useEffectEvent(onReconciled)
  useEffect(() => {
    if (!pending || !active || !connected) return
    let current = true
    let checking = false
    const lookup = async () => {
      const signal = pending.cancellation.signal
      if (checking || signal.aborted || document.hidden) return
      checking = true
      try {
        const receipt = await readForwardingReceipt(client, { case: 'receipt', value: { id: pending.id } }, pending.id)
        if (!current || signal.aborted) return
        setPending(undefined)
        if (receipt.errorCode) setError(new RemoteError(receipt.errorCode))
        else reconciled(pending.action)
        refresh.current()
      } catch (reason) {
        if (!current || signal.aborted) return
        if (reason instanceof RemoteError && unavailableCodes.has(reason.code)) {
          setPending(undefined)
          setError(reason)
        }
      } finally {
        checking = false
      }
    }
    const check = () => { void lookup() }
    check()
    const timer = window.setInterval(check, 5_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      current = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [client, pending, active, connected])

  async function run(action: ForwardingAction, restartProfileId?: string) {
    const availability = writeWindow.current
    if (!availability || submitting.current || pending) return false
    submitting.current = true
    setBusy(true)
    setError(undefined)
    const operationId = crypto.randomUUID()
    let sent = false
    try {
      if (action.case === 'restart' && restartProfileId) {
        const profile = await forwardingProfile(client, restartProfileId)
        // 预读期间可能已离开页面、重连或撤权，旧请求不能在新的操作环境中发出。
        if (availability.aborted) return false
        action = { case: 'restart', value: { ...action.value, version: profile.version } }
      }
      sent = true
      const receipt = await readForwardingReceipt(client, action, operationId)
      if (receipt.errorCode) {
        setError(new RemoteError(receipt.errorCode))
        return false
      }
      refresh.current()
      return true
    } catch (reason) {
      if (!sent && availability.aborted) return false
      if (sent && reason instanceof RemoteError && (reason.uncertain || lookupCodes.has(reason.code))) {
        setPending({ id: operationId, action: action.case, cancellation: new AbortController() })
      }
      else setError(reason)
      refresh.current()
      return false
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const clearPending = () => {
    pending?.cancellation.abort()
    setPending(undefined)
    refresh.current()
  }

  return { page, pending, error: error ?? readError, busy, run, refresh: () => refresh.current(), clearPending }
}
