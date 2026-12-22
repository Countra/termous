import type { RemoteDesktopMediaChanged } from '#entities/remote-desktop'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Tooltip } from 'antd'
import { Info, Monitor, RefreshCw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { desktopWindowControlCapability, matchesDesktopResume, type DesktopSource } from '@termous/remote-protocol/desktop'
import type { RemoteClient } from '#entities/remote-control'
import { FeedbackMessage, SelectControl } from '#shared/ui'
import { RemoteDesktop } from './RemoteDesktop'
import { sameSource, sourceFailure, sourceFailureMessage, validSourceList, type SourceFailure } from '../model/desktopSourceStatus'
import { RemoteConnectionPanel } from './RemoteConnectionPanel'
import styles from './RemoteHostDesktop.module.scss'

interface HostDesktopProps { onMediaDetails?: RemoteDesktopMediaChanged; client: RemoteClient; active: boolean }

export function RemoteHostDesktop(props: HostDesktopProps) {
  const connection = props.client.connection
  return <SourceView key={JSON.stringify([connection?.id, connection?.scope?.generation])} {...props} />
}

function SourceView({ client, active, onMediaDetails }: HostDesktopProps) {
  const { i18n } = useTranslation()
  const zh = i18n.language?.startsWith('zh') ?? false
  const [kind, setKind] = useState<'screen' | 'window'>(() => client.pendingDesktop?.target?.sourceKind === 'window' ? 'window' : 'screen')
  const [sources, setSources] = useState<DesktopSource[]>([])
  const [selected, setSelected] = useState<DesktopSource>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<SourceFailure>()
  const revision = useRef(0)
  const invalidate = useCallback(() => { ++revision.current }, [])
  const openFirstDisplay = useRef(!client.pendingDesktop)
  const selection = useRef<DesktopSource>(undefined)
  const select = useCallback((source?: DesktopSource) => {
    selection.current = source
    setSelected(source)
  }, [])
  const accessLost = useCallback((reason: unknown) => {
    const failure = sourceFailure(reason)
    if (failure !== 'access' && failure !== 'recording') return false
    invalidate()
    openFirstDisplay.current = false
    if (client.pendingDesktop?.target) client.pendingDesktop = undefined
    select()
    setLoading(false)
    setSources([])
    setError(failure)
    return true
  }, [client, invalidate, select])
  const load = useCallback(async () => {
    const current = ++revision.current
    const pending = client.pendingDesktop
    setLoading(true); setError(undefined)
    try {
      const response = await client.desktop({ action: 'sources', sourceKind: kind, continuityVersion: 1,
        ...(kind === 'window' && client.connection?.capabilities?.includes(desktopWindowControlCapability) ? { windowControlVersion: 1 } : {}) })
      if (current !== revision.current) return
      const items = response.sources
      if (!validSourceList(items, kind)) throw new Error('desktop_invalid_target')
      setSources(items)
      const resume = pending === client.pendingDesktop ? pending : undefined
      const previous = selection.current
      if (previous || resume?.target) {
        const match = previous ? items.find(source => sameSource(previous, source))
          : items.find(source => matchesDesktopResume(resume!, '', 0n, undefined, source.target))
        // 播放器按目标对象建立观看生命周期。同一来源更新标题时保留原目标引用。
        select(previous && match ? { ...match, target: previous.target } : match)
        if (!match) {
          if (resume?.target) client.pendingDesktop = undefined
          setError('stale')
        }
      } else if (openFirstDisplay.current && kind === 'screen' && !pending && !client.pendingDesktop && !document.hidden) {
        // 只在首次进入时按被控端顺序选屏。恢复失败、手动停止或切换来源后不再代选。
        select(items[0])
      }
    } catch (reason) {
      if (current !== revision.current) return
      if (accessLost(reason)) return
      setSources([])
      setError(sourceFailure(reason))
    } finally {
      if (current === revision.current) {
        openFirstDisplay.current = false
        setLoading(false)
      }
    }
  }, [accessLost, client, kind, select])
  useEffect(() => {
    if (active) void load()
    return invalidate
  }, [active, load, invalidate])
  const choose = (source?: DesktopSource) => {
    openFirstDisplay.current = false
    if (client.pendingDesktop?.target) client.pendingDesktop = undefined
    if (source) setError(undefined)
    select(source)
  }
  const chooseKind = (value: 'screen' | 'window') => {
    if (value === kind) return
    // 停止观看仍需接收同类来源的刷新及撤权结果。切换来源种类才淘汰在途查询。
    invalidate()
    choose()
    setLoading(true)
    setError(undefined)
    setSources([])
    setKind(value)
  }
  const target = selected?.target
  const options = sources.length || !selected ? sources : [selected]
  const loadingLabel = zh ? '正在获取画面来源' : 'Loading sources'
  const chooseLabel = zh ? '选择画面来源' : 'Choose a source'
  const windowControl = client.connection?.capabilities?.includes(desktopWindowControlCapability)
  const hint = kind === 'window' ? windowControl
    ? (zh ? '支持管理的窗口可以接管，最小化后仍可还原。' : 'Supported windows can be controlled and restored while minimized.')
    : (zh ? '窗口仅供观看，无法控制。' : 'Windows can be viewed but not controlled.')
    : (zh ? '控制会影响设备当前桌面，键盘输入发送到当前焦点应用。' : 'Control affects the device desktop. Keyboard input goes to the focused app.')
  return <section className={styles.panel} aria-label={zh ? '设备桌面' : 'Device desktop'}>
    <div className={styles.toolbar}>
      <div className={styles.title}><Monitor size={16} /><strong>{zh ? '设备桌面' : 'Device desktop'}</strong><Tooltip title={hint} trigger={['hover', 'focus', 'click']}><button type="button" className={styles.help} aria-label={zh ? '共享说明' : 'Sharing information'}><Info size={14} /></button></Tooltip></div>
      <div className={styles.controls}>
        <SelectControl size="small" className={styles.kind} value={kind} disabled={!active} onChange={chooseKind} aria-label={zh ? '来源类型' : 'Source type'} options={[{ value: 'screen', label: zh ? '显示器' : 'Displays' }, { value: 'window', label: windowControl ? (zh ? '窗口' : 'Windows') : (zh ? '窗口（只读）' : 'Windows (view only)') }]} />
        <SelectControl size="small" className={styles.sources} value={target?.sourceId} loading={loading} disabled={!active || !sources.length || loading}
          placeholder={loading ? loadingLabel : chooseLabel} aria-label={zh ? '画面来源' : 'Capture source'}
          options={options.map(source => ({ value: source.target?.sourceId, label: source.window?.state === 'minimized' ? `${source.title} · ${zh ? '已最小化' : 'Minimized'}` : source.title }))}
          onChange={id => choose(sources.find(source => source.target?.sourceId === id))} />
        <Tooltip title={zh ? '刷新来源' : 'Refresh sources'}><Button size="small" type="text" icon={<RefreshCw size={14} />} aria-label={zh ? '刷新来源' : 'Refresh sources'} disabled={!active} loading={loading} onClick={() => void load()} /></Tooltip>
        {target ? <Tooltip title={zh ? '停止观看' : 'Stop viewing'}><Button size="small" type="text" icon={<X size={15} />} aria-label={zh ? '停止观看' : 'Stop viewing'} onClick={() => choose()} /></Tooltip> : null}
      </div>
    </div>
    {error && target ? <FeedbackMessage type="warning" title={sourceFailureMessage(error, zh)} onClose={() => setError(undefined)} /> : null}
    <div className={styles.content}>
      {target ? <RemoteDesktop title={selected?.title} key={`${target.instanceId}:${target.sourceId}:${target.sourceGeneration}`} client={client} onMediaDetails={onMediaDetails} target={target} onHostClosed={accessLost} active={active} /> : <RemoteConnectionPanel
        state={loading ? 'busy' : error ? 'failed' : 'idle'}
        title={loading ? loadingLabel : sources.length ? chooseLabel
          : error ? (zh ? '画面来源暂不可用' : 'Sources unavailable')
          : (zh ? '暂无可用来源' : 'No sources available')}
        message={loading ? undefined : error ? sourceFailureMessage(error, zh)
          : sources.length ? (zh ? '选择显示器或窗口开始观看' : 'Select a display or window to view') : hint}>
        {!loading && (error ? !sources.length && <Button type="primary" disabled={!active} onClick={() => void load()}>{zh ? '重新获取' : 'Try again'}</Button>
          : sources.length > 0 && <small>{hint}</small>)}
      </RemoteConnectionPanel>}
    </div>
  </section>
}
