import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Input, Modal, Tooltip } from 'antd'
import { ArrowRight, ArrowUp, ChevronRight, CircleAlert, Folder, FolderOpen, FolderTree, LoaderCircle, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { uiStyles } from '#shared/ui'
import { validMountSource } from '../model/sourcePath'
import dialog from './Mounts.module.scss'
import styles from './MountDirectoryPicker.module.scss'

interface Props {
  profileId: string
  initialPath: string
  browseUrl: () => string
  onSelect: (path: string) => void
  onClose: () => void
}
interface Page {
  id: number
  path?: string
  directories?: { name: string; path: string }[]
  offset?: number
  next_offset?: number
  phase?: string
  error?: string
}

export function MountDirectoryPicker({ profileId, initialPath, browseUrl, onSelect, onClose }: Props) {
  const { t } = useTranslation()
  const [address, setAddress] = useState(initialPath)
  const [page, setPage] = useState<Page>()
  const [phase, setPhase] = useState('loading')
  const [error, setError] = useState('')
  const socket = useRef<WebSocket | undefined>(undefined)
  const serial = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const trail = useRef<HTMLElement>(null)
  const current = page?.path ?? (validMountSource(initialPath) && initialPath ? initialPath : '/')

  useLayoutEffect(() => {
    // 刷新同一页只替换内容，切换目录或翻页才重置滚动位置。
    if (list.current) list.current.scrollTop = 0
    if (trail.current) trail.current.scrollLeft = trail.current.scrollWidth
  }, [current, page?.offset])

  const load = useCallback((path: string, offset = 0, mode: 'refresh' | 'page' = 'refresh') => {
    if (!validMountSource(path)) { setError('source_invalid'); setPhase(''); return }
    path ||= '/'
    const id = ++serial.current
    setError('')
    setAddress(path)
    setPhase('loading')
    // 浏览通道会在空闲时被回收。已完成的响应仍有效，断开只影响正在加载的请求。
    let settled = false
    const failed = () => {
      if (settled || serial.current !== id) return
      settled = true
      setError('source_unavailable')
      setPhase('')
    }
    try {
      const existing = socket.current?.readyState === WebSocket.OPEN ? socket.current : undefined
      const ws = existing ?? new WebSocket(browseUrl())
      const refresh = !existing || mode === 'refresh'
      socket.current = ws
      const send = () => {
        try { ws.send(JSON.stringify({ id, file_profile_id: profileId, path, offset, refresh })) } catch { failed() }
      }
      ws.onmessage = (event: MessageEvent<string>) => {
        if (settled || serial.current !== id) return
        let data: Page
        try { data = JSON.parse(event.data) as Page } catch { failed(); return }
        if (!data || typeof data !== 'object') { failed(); return }
        if (data.id !== id) return
        if (data.phase) { setPhase(data.phase); return }
        settled = true
        setPhase('')
        if (data.error || data.path !== path) { setError(data.error || 'source_invalid'); return }
        setPage({ ...data, offset: data.offset ?? offset })
      }
      ws.onclose = failed
      ws.onerror = failed
      if (ws.readyState === WebSocket.OPEN) send()
      else ws.onopen = send
    } catch { failed() }
  }, [browseUrl, profileId])

  useEffect(() => {
    load(initialPath)
    return () => {
      const ws = socket.current
      if (ws) {
        ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
        ws.close()
      }
      socket.current = undefined
    }
  }, [initialPath, load])

  const parent = current.slice(0, current.lastIndexOf('/')) || '/'
  const loading = Boolean(phase)
  const navigate = address !== current
  const loadAddress = () => load(address, navigate ? 0 : page?.offset)
  const actionLabel = t(navigate ? 'mounts.loadDirectory' : 'mounts.refreshDirectory')
  const waiting = phase === 'waiting_host_trust'
  const progress = t(waiting ? 'mounts.states.waiting_host_trust' : 'mounts.loadingDirectory')
  const selectable = !loading && !error && page?.path && address === page.path
  const segments = current === '/' ? [''] : current.split('/')
  return <Modal open centered width={560} className={dialog.editor} rootClassName="termous-modal-root"
    title={<span className={dialog['editor-title']}>
      <span className={dialog['editor-title-icon']}><FolderTree size={17} aria-hidden="true" /></span>
      {t('mounts.browseDirectory')}
    </span>}
    onCancel={onClose} okText={t('mounts.chooseCurrent')} cancelText={t('app.cancel')}
    okButtonProps={{ disabled: !selectable }} onOk={() => { if (selectable) onSelect(current) }}>
    <div className={styles.toolbar}>
      <Tooltip title={t('mounts.parent')}>
        <Button type="text" aria-label={t('mounts.parent')} disabled={loading || current === '/'}
          icon={<ArrowUp size={16} />} onClick={() => load(parent)} />
      </Tooltip>
      <Input value={address} readOnly={loading} aria-label={t('mounts.sourceDirectory')}
        onChange={event => setAddress(event.target.value)}
        onPressEnter={event => {
          event.preventDefault()
          if (!loading && !event.nativeEvent.isComposing) loadAddress()
        }} />
      <Tooltip title={loading ? progress : actionLabel}>
        <Button type="text" aria-label={actionLabel} disabled={loading} onClick={loadAddress}
          icon={loading ? <LoaderCircle size={16} className={uiStyles['is-spinning']} />
            : navigate ? <ArrowRight size={16} /> : <RefreshCw size={16} />} />
      </Tooltip>
    </div>
    <nav ref={trail} className={styles.trail} aria-label={t('mounts.sourceDirectory')}>
      {segments.map((part, index) => {
        const target = segments.slice(0, index + 1).join('/') || '/'
        return <button key={target} type="button" title={target} aria-current={target === current ? 'location' : undefined}
          disabled={loading || (current === target && !navigate && !error)} onClick={() => load(target)}>
          {index > 0 && <ChevronRight size={12} aria-hidden="true" />}{part || t('mounts.root')}
        </button>
      })}
    </nav>
    <div className={styles.viewport}>
      <div className={styles.list} ref={list} aria-busy={loading} hidden={!!error || waiting}>
        {page?.directories?.map(dir => <button type="button" className={styles.folder} key={dir.path}
          disabled={loading} title={dir.name} onClick={() => load(dir.path)}>
          <Folder size={16} aria-hidden="true" /><span>{dir.name}</span><ChevronRight size={14} aria-hidden="true" />
        </button>)}
        {(!!page?.offset || !!page?.next_offset) && <div className={styles.pages}>
          {!!page.offset && <Button disabled={loading} type="link" onClick={() => load(current, Math.max(0, (page.offset || 0) - 100), 'page')}>{t('mounts.previousFolders')}</Button>}
          {!!page.next_offset && <Button disabled={loading} type="link" onClick={() => load(current, page.next_offset, 'page')}>{t('mounts.moreFolders')}</Button>}
        </div>}
      </div>
      {error ? <div className={styles.notice} role="alert">
        <CircleAlert size={22} aria-hidden="true" />
        {t(`mounts.states.${error}`, { defaultValue: t('mounts.states.source_unavailable') })}
        <Button size="small" onClick={loadAddress}>{t('app.retry')}</Button>
      </div> : loading ? <div role="status" className={waiting || !page ? styles.notice : styles.progress}>{progress}</div>
        : !page?.directories?.length && <div className={styles.notice}>
          <FolderOpen size={24} aria-hidden="true" />{t('mounts.noDirectories')}
        </div>}
    </div>
  </Modal>
}
