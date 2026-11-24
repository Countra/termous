import { Button, Space } from 'antd'
import { useContext, useEffect, useEffectEvent, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteForwardContext } from '../model/forwardRuntime'

const emptySubscription = () => () => undefined
const noPending = () => undefined

function usePendingForward() {
  const binding = useContext(NoteForwardContext)
  const pending = useSyncExternalStore(binding?.runtime.subscribe ?? emptySubscription, binding?.runtime.pending ?? noPending)
  return { binding, pending }
}

export function NoteForwardMonitor({ showPending = false }: { showPending?: boolean }) {
  const { binding, pending } = usePendingForward()
  const reconcile = useEffectEvent(() => {
    if (binding?.canWrite && !document.hidden) void binding.runtime.reconcile()
  })
  useEffect(() => {
    if (!binding?.canWrite || pending?.status !== 'pending') return
    const check = () => reconcile()
    check()
    const timer = window.setInterval(check, 4000)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [binding?.canWrite, binding?.runtime, pending?.operation, pending?.status])
  return showPending ? <NoteForwardPendingActions /> : null
}

export function NoteForwardPendingActions() {
  const { t } = useTranslation()
  const { binding, pending } = usePendingForward()
  if (!binding || pending?.status !== 'pending') return null
  return <Space wrap>
    <Button size="small" type="text" onClick={() => binding.openTask(pending.instance)}>
      {t(pending.action === 'stop' ? 'notes.forward.stopPending' : 'notes.forward.pending')}
    </Button>
    <Button size="small" type="text" onClick={() => binding.runtime.dismissPending(pending.operation)}>
      {t('notes.forward.endCheck')}
    </Button>
  </Space>
}
