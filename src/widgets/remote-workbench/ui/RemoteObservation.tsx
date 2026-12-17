import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Spin } from 'antd'
import { useTranslation } from 'react-i18next'
import type { AppTheme } from '#common/contracts'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { remoteErrorText, type ObservationTools, type RemoteCopy } from '#features/remote-control'
import { ProcessPanel, SystemInfoPanel, SystemMonitorPanel } from '#features/observability'
import { describeObservation, observationReader, type ObservationSession } from '../model/observation'

type Tool = keyof ObservationTools
type Slot = { tool: Tool; node: HTMLDivElement }
type Publish = (id: string, tools?: ObservationTools) => void

export function ObservedSession({ client, id, enabled, theme, copy, publish }: {
  client: RemoteClient; id: string; enabled: boolean; theme: AppTheme; copy: RemoteCopy; publish: Publish
}) {
  const { t } = useTranslation()
  const [view, setView] = useState<{ data: ObservationSession; target: string }>()
  const [slot, setSlot] = useState<Slot>()
  const [activated, setActivated] = useState(false)
  const [checked, setChecked] = useState(false)
  const [attempt, retry] = useState(0)
  const [error, setError] = useState('')
  const [infoError, setInfoError] = useState('')
  const [loading, setLoading] = useState(false)
  const [refresh, forceRefresh] = useState(0)
  const applied = useRef(0)
  const [change, setChange] = useState(0)
  const target = view?.target
  const fail = useCallback((e: unknown) => {
    if (e instanceof RemoteError && e.code === 'not_found') return copy.processGone
    const text = remoteErrorText(copy, e)
    return text === copy.error || text === copy.uncertain ? copy.observationFailed : text
  }, [copy])
  const invalidate = useCallback(() => {
    setChecked(false)
    setView(undefined)
    setInfoError('')
    retry(n => n + 1)
  }, [])
  const gateway = useMemo(() => target && observationReader(client, id, target, invalidate, fail), [client, id, target, invalidate, fail])
  useEffect(() => {
    if (!enabled) { setChecked(false); return }
    const controller = new AbortController()
    const signal = controller.signal
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      try {
        const value = await describeObservation(client, id, signal)
        if (signal.aborted) return
        setView(old => old?.target === value.target && old.data.observation_revision === value.data.observation_revision ? old : value)
        setChecked(true)
        setError('')
        if (value.data.ssh_runtime?.status === 'probing') timer = setTimeout(check, 2000)
      } catch (reason) {
        if (signal.aborted) return
        setView(undefined)
        setError(fail(reason))
      }
    }
    void check()
    const off = client.onEvent(event => {
      if (event.value.case !== 'observationChanged') return
      const hint = event.value.value
      if (hint.sessionId === id && !hint.subscriptionId) setChange(n => n + 1)
    })
    return () => { off(); controller.abort(); clearTimeout(timer) }
  }, [client, id, enabled, attempt, fail])

  const runtime = view?.data.ssh_runtime
  const system = runtime?.tools?.inventory === true
  const monitor = !!runtime?.observability?.monitor
  const processes = !!runtime?.observability?.process
  useLayoutEffect(() => {
    const render = (tool: Tool) => <ToolSlot tool={tool} show={setSlot} />
    const available: ObservationTools = {}
    if (system || runtime?.status === 'unknown' || error) available.system = render('system')
    if (monitor) available.monitor = render('monitor')
    if (processes) available.processes = render('processes')
    publish(id, available)
    return () => publish(id)
  }, [id, publish, system, monitor, processes, runtime?.status, error])
  useEffect(() => { if (slot?.tool === 'monitor') setActivated(true) }, [slot])
  const active = enabled && checked
  const needsInfo = active && (system || runtime?.status === 'unknown') && (slot?.tool === 'system' || slot?.tool === 'monitor')
  useEffect(() => {
    if (!gateway || !needsInfo || !system && refresh === applied.current) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout>
    async function load(force: boolean) {
      setLoading(true)
      try {
        if (!gateway) return
        const data = await gateway.inventory(force, signal)
        if (signal.aborted) return
        const probing = data.ssh_runtime?.status === 'probing'
        const waiting = data.ssh_runtime?.status === 'ready' && (data.inventory_status === 'collecting' || data.inventory_status === 'idle')
        if (probing) { retry(n => n + 1); setLoading(false); return }
        setInfoError(data.inventory_status === 'failed' ? copy.observationFailed : '')
        setView(old => old && old.target === target && !(old.data.inventory_status === 'ready' && (waiting || data.inventory_status === 'failed'))
          ? { target: old.target, data } : old)
        if (waiting) { timer = setTimeout(() => void load(false), 2500); return }
      } catch (reason) { if (!signal.aborted) setInfoError(fail(reason)) }
      if (!signal.aborted) setLoading(false)
    }
    void load(refresh !== applied.current)
    applied.current = refresh
    return () => { controller.abort(); clearTimeout(timer) }
  }, [gateway, system, needsInfo, change, refresh, target, fail, copy])
  const retryInfo = () => forceRefresh(n => n + 1)
  const available = active && gateway && view
  return <>
    {gateway && view && monitor && activated && <SystemMonitorPanel key={target} api={gateway.reader} sessions={[view.data]} activeSessionId={id}
      slot={slot?.tool === 'monitor' ? slot.node : null} visible={active} suspended={!active} theme={theme}
      inventoryRequesting={loading} inventoryRequestError={infoError} onRetryInventory={retryInfo} />}
    {slot && slot.tool !== 'monitor' && createPortal(error ? <div role="alert">{error} <Button size="small" onClick={invalidate}>{copy.refresh}</Button></div>
      : available && gateway ? slot.tool === 'system' ? <SystemInfoPanel key={target} session={available.data} t={t}
        requesting={loading} requestError={infoError} onRetry={retryInfo} />
      : <ProcessPanel key={target} api={gateway.reader} session={available.data} enabled={active} /> : <Spin />, slot.node)}
  </>
}

function ToolSlot({ tool, show }: { tool: Tool; show: (slot?: Slot) => void }) {
  const ref = useCallback((node: HTMLDivElement | null) => show(node ? { node, tool } : undefined), [show, tool])
  return <div ref={ref} style={{ display: 'contents' }} />
}
