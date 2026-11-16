import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button, Input, Tag, Tooltip } from 'antd'
import { ImagePlus, Send, Square } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import type { CodingAgentModel, CodingAgentOptions, CodingAgentResource, CodingAgentAction, CodingAgentCommand } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentScope, CodingAgentCatalogEntry } from '#common/coding-agent'
import type { CodingAgentDraftStore } from '../model/draftStore'
import styles from './CodingAgent.module.scss'

export function CodingAgentComposer({ api, scope, sessionId, directory, models, running, loaded, busy, turnId, drafts, draftKey, send, upload, onError, planAvailable }: {
  api: CodingAgentGateway; scope: CodingAgentScope; sessionId: string; directory: string; models: CodingAgentModel[]; running: boolean; loaded: boolean; busy: boolean; turnId?: string; drafts: CodingAgentDraftStore; draftKey: string
  send: (action: CodingAgentAction, body: Partial<CodingAgentCommand>) => Promise<unknown>; upload: (file: File) => Promise<CodingAgentResource>; onError: (error: string) => void; planAvailable: boolean
}) {
  const { t } = useTranslation(), [uploading, setUploading] = useState(false)
  const entry = useSyncExternalStore(drafts.subscribe, () => drafts.get(draftKey))
  const { text, options, images, skillIds } = entry.draft
  const setOptions = (update: (options: CodingAgentOptions) => CodingAgentOptions) => drafts.update(draftKey, (draft) => ({ ...draft, options: update(draft.options) }))
  const setImages = (update: (images: CodingAgentResource[]) => CodingAgentResource[]) => drafts.update(draftKey, (draft) => ({ ...draft, images: update(draft.images) }))
  const setSkillIds = (value: string[]) => drafts.update(draftKey, (draft) => ({ ...draft, skillIds: value }))
  const [skills, setSkills] = useState<CodingAgentCatalogEntry[]>([])
  const { source_id, generation } = scope
  useEffect(() => { const controller = new AbortController(); void api.catalog({ source_id, generation }, 'skills', directory, controller.signal).then((items) => { if (!controller.signal.aborted) setSkills(items) }).catch((e: Error) => { if (!controller.signal.aborted) onError(e.message) }); return () => controller.abort() }, [api, source_id, generation, directory, onError])
  const [queueAvailable, setQueueAvailable] = useState(false)
  useEffect(() => {
    setQueueAvailable(false)
    if (!loaded) return
    const controller = new AbortController()
    void api.queue({ source_id, generation }, sessionId, undefined, controller.signal).then(() => { if (!controller.signal.aborted) setQueueAvailable(true) }).catch(() => { /* 版本或会话不支持时不声明队列可用，详情区保留具体读取错误。 */ })
    return () => controller.abort()
  }, [api, source_id, generation, sessionId, loaded])
  const picker = useRef<HTMLInputElement>(null)
  const model = models.find((m) => m.id === options.model)
  const updateText = (value: string) => drafts.update(draftKey, (draft) => ({ ...draft, text: value }))
  const uploadBusy = useRef(false)
  async function add(files: File[]) {
    if (uploadBusy.current || !loaded) return
    uploadBusy.current = true; setUploading(true)
    try {
      for (const file of files.slice(0, Math.max(0, 8 - drafts.get(draftKey).draft.images.length))) {
        const image = await upload(file)
        setImages((previous) => [...previous, image].slice(0, 8))
      }
    } catch (e) { onError(e instanceof Error ? e.message : String(e)) }
    finally { uploadBusy.current = false; setUploading(false) }
  }
  async function submit(action: CodingAgentAction) {
    const submitted = drafts.begin(draftKey)
    if (!submitted) return
    try {
      await send(action, { input: { text: submitted.text, resource_ids: submitted.images.map((i) => i.id), skill_ids: submitted.skillIds }, options: submitted.options, turn_id: turnId })
      drafts.finish(draftKey, submitted)
    } catch { drafts.finish(draftKey) }
  }
  const enabled = loaded && !busy && !entry.submitting && !uploading && (text.trim().length > 0 || images.length > 0)
  return <div className={styles.composer}>
    <div className={styles.options}>
      <SelectControl aria-label={t('codingAgent.model')} placeholder={t('codingAgent.model')} value={options.model} allowClear onChange={(value) => setOptions((o) => ({ ...o, model: value, effort: undefined, mode: value ? o.mode : undefined }))} options={models.map((m) => ({ value: m.id, label: m.name || m.id }))} />
      <SelectControl aria-label={t('codingAgent.effort')} placeholder={t('codingAgent.effort')} value={options.effort} allowClear disabled={!model} onChange={(value) => setOptions((o) => ({ ...o, effort: value }))} options={model?.efforts.map((effort) => ({ value: effort, label: effort })) ?? []} />
      <SelectControl aria-label={t('codingAgent.mode')} placeholder={t('codingAgent.inherit')} value={options.mode} allowClear disabled={!options.model} onChange={(value) => setOptions((o) => ({ ...o, mode: value }))} options={[{ value: 'default', label: t('codingAgent.default') }, { value: 'plan', label: 'Plan', disabled: !planAvailable }]} />
      <SelectControl aria-label={t('codingAgent.sandbox')} placeholder={t('codingAgent.sandbox')} value={options.sandbox} allowClear onChange={(value) => setOptions((o) => ({ ...o, sandbox: value }))} options={[{ value: 'read-only', label: t('codingAgent.readOnly') }, { value: 'workspace-write', label: t('codingAgent.workspaceWrite') }, { value: 'danger-full-access', label: t('codingAgent.fullAccess') }]} />
      <SelectControl aria-label={t('codingAgent.approval')} placeholder={t('codingAgent.approval')} value={options.approval} allowClear onChange={(value) => setOptions((o) => ({ ...o, approval: value }))} options={[{ value: 'on-request', label: t('codingAgent.onRequest') }, { value: 'untrusted', label: t('codingAgent.untrusted') }, { value: 'never', label: t('codingAgent.never') }]} />
    </div>
    {skills.some((s) => s.enabled) && <SelectControl mode="multiple" aria-label="Skills" placeholder="Skills" value={skillIds} options={skills.filter((s) => s.enabled).map((s) => ({ value: s.id, label: s.name }))} onChange={setSkillIds} />}
    <small className={styles.hint}>{t('codingAgent.nextTurn')}</small>
    <Input.TextArea value={text} onChange={(e) => updateText(e.target.value)} placeholder={t('codingAgent.placeholder')} autoSize={{ minRows: 3, maxRows: 10 }} maxLength={128 * 1024} disabled={!loaded} onPaste={(e) => { const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/')); if (files.length) { e.preventDefault(); void add(files) } }} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && enabled) { e.preventDefault(); void submit(running ? 'steer' : 'send') } }} />
    <div className={styles.attachments}>{images.map((image) => <Tag key={image.id} closable onClose={() => setImages((items) => items.filter((i) => i.id !== image.id))}>{image.name}</Tag>)}</div>
    <div className={styles['composer-actions']}>
      <input ref={picker} type="file" accept="image/png,image/jpeg" multiple hidden onChange={(e) => { void add([...e.target.files ?? []]); e.target.value = '' }} />
      <Tooltip title={t('codingAgent.image')}><Button type="text" aria-label={t('codingAgent.image')} icon={<ImagePlus size={18} />} disabled={!loaded} loading={uploading} onClick={() => picker.current?.click()} /></Tooltip>
      <div className={styles.actions}>{running && <Button danger icon={<Square size={13} />} onClick={() => { void send('interrupt', { turn_id: turnId }).catch(() => undefined) }}>{t('codingAgent.stop')}</Button>}{running && <Button disabled={!enabled || !queueAvailable} title={!queueAvailable ? t('codingAgent.queueUnavailable') : undefined} onClick={() => void submit('queue-add')}>{t('codingAgent.queue')}</Button>}<Button type="primary" icon={<Send size={15} />} loading={busy} disabled={!enabled} onClick={() => void submit(running ? 'steer' : 'send')}>{t(running ? 'codingAgent.steer' : 'codingAgent.send')}</Button></div>
    </div>
  </div>
}
