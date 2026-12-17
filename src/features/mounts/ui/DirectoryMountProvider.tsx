import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { App } from 'antd'
import { useTranslation } from 'react-i18next'
import type { FileSession } from '#entities/file'
import { DirectoryMountContext, type DirectoryMountRequest } from '#entities/mount'
import { termousNotificationClassName } from '#shared/ui'
import type { MountWorkspaceProps } from '../model/types'
import { validMountSource } from '../model/sourcePath'
import { MountEditor } from './MountEditor'
import { MountNoticeRoute, MountNoticeTitle } from './MountNotice'

interface Props extends Pick<MountWorkspaceProps, 'environment' | 'connected' | 'instances' | 'fileProfiles' | 'hosts' | 'save' | 'start'> {
  sessions: FileSession[]
  closing: readonly string[]
  onView: () => void
  children: ReactNode
}

export function DirectoryMountProvider({ environment, connected, instances, fileProfiles, hosts, sessions, closing, onView, children, save, start }: Props) {
  const { notification } = App.useApp()
  const { t } = useTranslation()
  const [draft, setDraft] = useState<(DirectoryMountRequest & { version: string })>()
  const [persist, setPersist] = useState(false)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const [pending, setPending] = useState<string[]>([])
  const noticeTitle = useCallback((label: string, key: string) => <MountNoticeTitle label={label} onView={() => {
    notification.destroy(key)
    onView()
  }} />, [notification, onView])
  const enabled = connected && environment?.available && environment.source_path_supported
  const open = useCallback((request: DirectoryMountRequest) => {
    const source = fileProfiles.find(item => item.id === request.profileId)
    if (!source || !validMountSource(request.path) || !request.path) {
      notification.warning({ title: t('mounts.profileUnavailable'), className: termousNotificationClassName })
      return
    }
    setPersist(false)
    setDraft({ ...request, version: source.updated_at })
  }, [fileProfiles, notification, t])

  const current = !!draft && enabled && !closing.includes(draft.sessionId)
    && fileProfiles.some(item => item.id === draft.profileId && item.updated_at === draft.version)
    && sessions.some(item => item.id === draft.sessionId && item.origin === 'app' && item.status === 'connected'
      && item.file_access_profile_id === draft.profileId && (item.connection_generation ?? 0) === draft.generation)
  const validDraft = useRef<typeof draft>(undefined)
  useLayoutEffect(() => {
    validDraft.current = current ? draft : undefined
    return () => { validDraft.current = undefined }
  }, [current, draft])

  useEffect(() => {
    if (!busy && draft && !current) {
      setDraft(undefined)
      notification.warning({ title: t('mounts.sessionChanged'), className: termousNotificationClassName })
    }
  }, [busy, current, draft, notification, t])

  useEffect(() => {
    if (!connected || !pending.length) return
    const finished = instances.filter(item => pending.includes(item.id) && (item.ready || item.state === 'failed' || item.state === 'stopped' || item.source_error))
    if (!finished.length) return
    for (const item of finished) {
      const reason = item.source_error || item.failure?.code
      const detail = reason?.startsWith('source_')
        ? t(`mounts.states.${reason}`, { defaultValue: t('mounts.states.source_unavailable') })
        : item.failure?.message || item.name
      notification[item.ready ? 'success' : 'warning']({
        key: item.id, title: noticeTitle(t(item.ready ? 'mounts.directoryReady' : 'mounts.notReady'), item.id),
        description: item.ready ? <MountNoticeRoute instance={item} /> : detail,
        role: item.ready ? 'status' : 'alert',
        className: termousNotificationClassName,
      })
    }
    setPending(ids => ids.filter(id => !finished.some(item => item.id === id)))
  }, [connected, instances, notification, pending, t, noticeTitle])

  const report = (error: unknown) => notification.error({
    key: 'directory-mount-error', title: noticeTitle(t('mounts.operationFailed'), 'directory-mount-error'),
    description: error instanceof Error ? error.message : String(error), className: termousNotificationClassName,
  })

  return <DirectoryMountContext.Provider value={enabled ? open : undefined}>
    {children}
    {draft && <MountEditor temporary environment={environment} fileProfiles={fileProfiles} hosts={hosts}
      quick={{ ...draft, save: persist, onSaveChange: setPersist }} busy={busy} onClose={() => setDraft(undefined)} onError={report}
      onSubmit={async input => {
        if (submitting.current || validDraft.current !== draft) return
        submitting.current = true
        setBusy(true)
        try {
          const config = { ...input, file_profile_id: draft.profileId, source_path: draft.path, auto_start: false }
          const saved = persist ? await save(undefined, config) : undefined
          // 配置落库后只允许从保存项重试，避免启动失败时重复创建。
          if (saved) {
            setDraft(undefined)
            if (validDraft.current !== draft) throw new Error(t('mounts.savedSessionChanged'))
          }
          const instance = await start(saved ? { profile_id: saved.id, expected_updated_at: saved.updated_at } : { temporary: config })
          setDraft(undefined)
          notification.info({
            key: instance.id, title: noticeTitle(t('mounts.states.starting'), instance.id), role: 'status',
            description: <MountNoticeRoute instance={instance} />, className: termousNotificationClassName,
          })
          setPending(ids => [...ids, instance.id])
        } catch (error) { report(error) } finally {
          setBusy(false)
          submitting.current = false
        }
      }} />}
  </DirectoryMountContext.Provider>
}
