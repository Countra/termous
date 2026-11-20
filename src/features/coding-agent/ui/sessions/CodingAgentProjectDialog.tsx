import { useContext, useEffect, useRef, useState } from 'react'
import { Alert, Button, Input, Modal } from 'antd'
import { FolderOpen, Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentProject, CodingAgentProjectDirectory } from '#common/coding-workspace'
import { CodingAgentHost } from '../hostControls'
import { getTermousBridge } from '#shared/bridge'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './CodingAgentDirectory.module.scss'

export function CodingAgentProjectDialog({ project, save, close }: { project?: CodingAgentProject; save: (value: { name: string; directories: CodingAgentProjectDirectory[] }) => Promise<unknown>; close: () => void }) {
  const { t } = useTranslation(), [name, setName] = useState(project?.name ?? ''), [directories, setDirectories] = useState(project?.directories ?? [])
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), saving = useRef(false)
  const host = useContext(CodingAgentHost)
  const alive = useRef(true), directoryRead = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  async function submit() {
    if (!alive.current || saving.current) return
    directoryRead.current++
    saving.current = true; setBusy(true); setError('')
    try { await save({ name: name.trim(), directories: host && !host.full ? [] : directories }); if (alive.current) close() }
    catch (e) { if (alive.current) setError(e instanceof Error ? e.message : String(e)) }
    finally { saving.current = false; if (alive.current) setBusy(false) }
  }
  async function pick() {
    if (!alive.current || saving.current) return
    const read = ++directoryRead.current
    try {
      const paths = await (host ? host.pick() : getTermousBridge()?.files?.pickDirectory()), path = paths?.[0]
      // 原生选择框可能迟到；已提交或卸载的草稿不再接收结果，容量以最新草稿为准。
      if (path && alive.current && !saving.current && read === directoryRead.current) setDirectories(values => values.length >= 20 || values.some(d => d.path === path) ? values : [...values, { id: crypto.randomUUID(), path }])
    }
    catch (e) { if (alive.current && read === directoryRead.current) setError(e instanceof Error ? e.message : String(e)) }
  }
  return <Modal open centered rootClassName={modalSurfaceStyles.root} title={t(project ? 'codingAgent.editProject' : 'codingAgent.newProject')}
    onCancel={() => { if (!busy) close() }} onOk={() => void submit()} confirmLoading={busy} okText={t('codingAgent.save')} cancelText={t('codingAgent.cancel')}
    okButtonProps={{ disabled: !name.trim() || directories.some(d => !d.path.trim()) }} cancelButtonProps={{ disabled: busy }} closable={!busy}>
    <div className={styles['project-form']}>
      {error && <Alert type="error" title={error} />}
      <label>{t('codingAgent.projectName')}<Input autoFocus maxLength={128} value={name} disabled={busy} onChange={event => setName(event.target.value)} onPressEnter={() => { if (name.trim() && !directories.some(d => !d.path.trim())) void submit() }} /></label>
      <div className={styles['directory-label']}><span>{t('codingAgent.projectDirectories')}</span><Button type="text" size="small" icon={<FolderOpen size={14} />} disabled={busy || host?.full === false || directories.length >= 20} onClick={() => void pick()}>{t('codingAgent.chooseDirectory')}</Button></div>
      {directories.map((directory, index) => <div className={styles['directory-input']} key={directory.id}>
        <Input aria-label={`${t('codingAgent.directory')} ${index + 1}`} value={directory.path} disabled={busy || host?.full === false} onChange={event => setDirectories(values => values.map(d => d.id === directory.id ? { ...d, path: event.target.value } : d))} />
        <Button type="text" aria-label={t('codingAgent.removeDirectory')} disabled={busy || host?.full === false} icon={<X size={14} />} onClick={() => setDirectories(values => values.filter(d => d.id !== directory.id))} />
      </div>)}
      <Button type="dashed" icon={<Plus size={14} />} disabled={busy || host?.full === false || directories.length >= 20} onClick={() => setDirectories(values => [...values, { id: crypto.randomUUID(), path: '' }])}>{t('codingAgent.addDirectory')}</Button>
    </div>
  </Modal>
}
