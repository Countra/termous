import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Tag } from 'antd'
import { useTranslation } from 'react-i18next'
import type { HostDesktopAccess, RemoteAccessLocation, RemoteLauncher } from '#common/contracts'
import { unwrap } from '#entities/remote-control'
import { FeedbackMessage } from '#shared/ui'
import styles from './RemoteAccessPanels.module.scss'

export function HostDesktopAccesses({ api, generation, focus }: { api: RemoteLauncher; generation: string; focus?: RemoteAccessLocation }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<HostDesktopAccess[]>([])
  const [error, setError] = useState(false)
  const [stopping, setStopping] = useState<string>()
  const version = useRef(0)
  const selection = useRef<HTMLDivElement>(null)
  const focused = useRef<RemoteAccessLocation>(undefined)
  const selectedID = focus?.generation === generation ? items.find(item => item.connection_id === focus.connectionId && item.device_id === focus.deviceId)?.id : undefined
  useEffect(() => {
    if (!focus || focused.current === focus || !selectedID || !selection.current) return
    focused.current = focus
    selection.current.scrollIntoView?.({ block: 'nearest' })
    selection.current.focus({ preventScroll: true })
  }, [focus, selectedID])
  const invalidate = useCallback(() => { ++version.current }, [])
  const reload = useCallback(async () => {
    if (!api.hostDesktopAccesses) return
    const request = ++version.current
    try {
      const values = unwrap(await api.hostDesktopAccesses(generation))
      if (request === version.current) { setItems(values); setError(false) }
    } catch { if (request === version.current) setError(true) }
  }, [api, generation])
  useEffect(() => {
    void reload()
    const timer = setInterval(() => void reload(), 3000)
    return () => { clearInterval(timer); invalidate() }
  }, [reload, invalidate])
  const stop = async (id: string) => {
    if (!api.stopHostDesktopAccess || stopping) return
    setStopping(id)
    try { unwrap(await api.stopHostDesktopAccess(generation, id)); await reload() }
    catch { setError(true) }
    finally { setStopping(undefined) }
  }
  if (!api.hostDesktopAccesses) return null
  return <section className={`${styles.panel} ${styles.accesses}`} aria-label={t('hostDesktop.activeAccesses')}>
    <header className={styles.heading}><div><h3>{t('hostDesktop.activeAccesses')}</h3></div></header>
    {error && <FeedbackMessage type="warning" title={t('hostDesktop.accessFailed')} />}
    {!items.length && !error && <p className={styles.hint}>{t('hostDesktop.noAccesses')}</p>}
    {items.map(item => <div className={styles['permission-row']} key={item.id} ref={item.id === selectedID ? selection : undefined} tabIndex={item.id === selectedID ? -1 : undefined}>
      <div><h4>{item.title}</h4><p>{[item.remote_device?.name, item.device_id].filter(Boolean).join(' · ')}</p></div>
      <span className={styles['access-actions']}><Tag>{t(item.stopping ? 'hostDesktop.stopping' : item.controlling ? 'hostDesktop.controlling' : 'hostDesktop.observing')}</Tag>
        <Button danger disabled={!!stopping || item.stopping} loading={stopping === item.id} onClick={() => void stop(item.id)}>{t('hostDesktop.stopAccess')}</Button>
      </span>
    </div>)}
  </section>
}
