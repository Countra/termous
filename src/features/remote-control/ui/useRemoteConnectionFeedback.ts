import { App } from 'antd'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteConnectionCloseReceipt } from '#common/contracts'

const feedbackTypes = {
  canceled: 'success',
  disconnected: 'success',
  peerUnconfirmed: 'warning',
  cancelUncertain: 'warning',
  disconnectUncertain: 'warning',
  cancelFailed: 'error',
  disconnectFailed: 'error',
  viewFailed: 'error',
} as const

interface PendingClose {
  scope: string
  key: string
  name: string
  receipt: RemoteConnectionCloseReceipt
  expiresAt: number
}

export function useRemoteConnectionFeedback(scope: string, closeResults?: readonly RemoteConnectionCloseReceipt[]) {
  const { message } = App.useApp()
  const { t } = useTranslation()
  const id = useId()
  const messages = useRef(new Set<string>())
  const [pending, setPending] = useState<PendingClose[]>([])

  const show = useCallback((rowKey: string, feedback: keyof typeof feedbackTypes, name: string) => {
    const key = `${id}:${scope}:${rowKey}`
    const type = feedbackTypes[feedback]
    const active = messages.current
    active.add(key)
    void message.open({ key, type, content: t(`remoteConnections.feedback.${feedback}`, { name }),
      duration: type === 'success' ? 3 : 5, onClose: () => active.delete(key) })
  }, [id, message, scope, t])

  useEffect(() => {
    const active = messages.current
    return () => {
      for (const key of active) message.destroy(key)
      active.clear()
    }
  }, [message, scope])

  useEffect(() => {
    const consumed = new Set<PendingClose>()
    for (const item of pending) {
      if (item.scope !== scope || item.expiresAt <= Date.now()) {
        consumed.add(item)
        continue
      }
      // 接口和状态流可能先后到达，优先使用已结算的接口回执。
      const receipt = item.receipt.notification !== 'pending' ? item.receipt
        : closeResults?.find(value => value.connection_id === item.receipt.connection_id) ?? item.receipt
      if (!receipt.closed || receipt.notification === 'pending') continue
      show(item.key, receipt.notification === 'unconfirmed' ? 'peerUnconfirmed' : 'disconnected', item.name)
      consumed.add(item)
    }
    if (consumed.size > 0) setPending(previous => previous.filter(item => !consumed.has(item)))
  }, [closeResults, pending, scope, show])

  const trackClose = (key: string, name: string, receipt: RemoteConnectionCloseReceipt) => {
    // 状态流长时间中断时可能错过已回收的回执，只保留近期操作。
    const item = { scope, key, name, receipt, expiresAt: Date.now() + 120_000 }
    setPending(previous => [...previous.filter(close => close.key !== key), item])
  }

  const isClosing = (key: string) => pending.some(item => item.scope === scope && item.key === key)
  return { show, trackClose, isClosing }
}
