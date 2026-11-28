import { useEffect, useState } from 'react'
import { Alert, Button, Input, Modal, Spin } from 'antd'
import { ArrowUp, File, Folder } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { asRecord } from '#common/coding-workbench'
import { modalSurfaceStyles } from '#shared/ui'
import type { ManagementCall } from './transport'
import styles from '../Workbench.module.scss'

export function HostFilePicker({ call, directory, generation, grantId, sessionId, files, finish }: {
  call: ManagementCall; grantId: string; directory: string; generation: string; sessionId: string; files: boolean; finish: (paths: string[]) => void
}) {
  const { t } = useTranslation()
  const [path, setPath] = useState(directory), [address, setAddress] = useState(directory)
  const [cursor, setCursor] = useState(''), [loading, setLoading] = useState(false), [attempt, setAttempt] = useState(0)
  function navigate(value: string) { setCursor(''); setPath(value); setAddress(value); setAttempt(n => n + 1) }
  const [listing, setListing] = useState<{ directory: string; parent: string; next: string; items: { name: string; path: string; directory: boolean }[] }>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    if (!cursor) setListing(undefined)
    setLoading(true); setError('')
    void call(Action.BROWSE, { grantId, generation, sessionId, cursor, management: { directory: path } }, controller.signal).then(value => {
      const row = asRecord(value)
      if (typeof row.directory !== 'string' || typeof row.parent !== 'string' || !Array.isArray(row.items)) throw new Error('coding_directory_invalid')
      const items = row.items.map(item => {
        const entry = asRecord(item)
        if (typeof entry.directory !== 'boolean' || typeof entry.name !== 'string' || typeof entry.path !== 'string') throw new Error('coding_directory_invalid')
        return { name: entry.name, path: entry.path, directory: entry.directory }
      })
      if (controller.signal.aborted) return
      const page = { directory: row.directory, parent: row.parent, next: typeof row.next_cursor === 'string' ? row.next_cursor : '', items }
      setListing(previous => cursor && previous?.directory === page.directory ? { ...page, items: [...previous.items, ...items] } : page)
      if (!cursor) setAddress(page.directory)
    }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [call, generation, grantId, sessionId, path, cursor, attempt])
  return <Modal open centered rootClassName={modalSurfaceStyles.root} title={t(files ? 'codingAgent.addFiles' : 'codingAgent.chooseDirectory')}
    onCancel={() => finish([])} onOk={() => finish(listing?.directory ? [listing.directory] : [])}
    okButtonProps={{ disabled: files || !listing?.directory || loading || !!error || address !== listing.directory }} okText={t('codingAgent.confirm')} cancelText={t('codingAgent.cancel')}>
    <div className={styles['host-directory']}>
      <header><Button type="text" icon={<ArrowUp size={16} />} disabled={!listing?.parent || listing.parent === listing.directory}
        aria-label={t('codingAgent.parentDirectory')} onClick={() => listing && navigate(listing.parent)} />
        <Input aria-label={t('codingAgent.directory')} value={address} onChange={e => setAddress(e.target.value)} onPressEnter={() => navigate(address.trim())} /></header>
      {error ? <Alert type="warning" title={error} action={<Button onClick={() => setAttempt(n => n + 1)}>{t('codingAgent.retry')}</Button>} /> : !listing ? <Spin /> :
        <div>{listing.items.filter(item => files || item.directory).map(item => <Button type="text" key={item.path} icon={item.directory ? <Folder size={15} /> : <File size={15} />}
          onClick={() => item.directory ? navigate(item.path) : finish([item.path])}>{item.name}</Button>)}{listing.next && <Button type="text" loading={loading} onClick={() => setCursor(listing.next)}>{t('codingAgent.more')}</Button>}</div>}
    </div>
  </Modal>
}
