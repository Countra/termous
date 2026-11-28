import { useCallback, useEffect, useRef, useState } from 'react'
import type { CodexMcpAction, CodexMcpConfiguration, CodexMcpReceipt, CodexMcpSelection } from '#common/coding-agent'
import { TermousApiError } from '#shared/api'
import type { CodexMcpGateway } from './mcpGateway'

export function useCodexMcpConfiguration(gateway: Pick<CodexMcpGateway, 'mcpConfiguration' | 'mcpAction'>, target: CodexMcpSelection) {
  const [configuration, setConfiguration] = useState<CodexMcpConfiguration>()
  const [reading, setReading] = useState(true)
  const [readError, setReadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [result, setResult] = useState<CodexMcpReceipt>()
  const [saving, setSaving] = useState(false)
  const read = useRef<AbortController | null>(null)
  const pending = useRef(false)
  const active = useRef(false)

  const reload = useCallback(async (serverName?: string) => {
    read.current?.abort()
    const controller = new AbortController()
    read.current = controller
    setReading(true)
    setReadError('')
    try {
      const current = serverName ? await gateway.mcpConfiguration(target, controller.signal, serverName)
        : await gateway.mcpConfiguration(target, controller.signal)
      if (controller.signal.aborted) return
      setConfiguration(current)
      return current
    } catch (error) {
      if (!controller.signal.aborted) setReadError(mcpErrorCode(error))
    } finally {
      if (!controller.signal.aborted) setReading(false)
      if (read.current === controller) read.current = null
    }
  }, [gateway, target])

  useEffect(() => {
    active.current = true
    void reload()
    return () => {
      active.current = false
      read.current?.abort()
    }
  }, [reload])

  const submit = async (action: CodexMcpAction) => {
    if (pending.current) return
    pending.current = true
    setSaving(true)
    setActionError('')
    setResult(undefined)
    try {
      const receipt = await gateway.mcpAction(action)
      if (active.current) {
        setResult(receipt)
        if (receipt.configuration) setConfiguration(receipt.configuration)
        else await reload()
      }
      return receipt
    } catch (error) {
      if (active.current) {
        setActionError(mcpErrorCode(error))
        // 写入或回执可能中断，先同步实际配置，再允许用最新版本手动提交。
        await reload()
      }
    } finally {
      pending.current = false
      if (active.current) setSaving(false)
    }
  }

  return { configuration, reading, readError, actionError, saving, result, reload, submit }
}

export function mcpErrorCode(error: unknown): string {
  return error instanceof TermousApiError ? error.code : 'unknown'
}
