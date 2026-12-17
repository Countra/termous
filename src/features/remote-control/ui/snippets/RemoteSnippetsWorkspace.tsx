import { Button, Modal, Skeleton, Tooltip } from 'antd'
import { ArrowLeft, FileCode2, FolderCog, LockKeyhole, Plus } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteClient } from '#entities/remote-control'
import { useElementWidth, useRafResizablePanelWidth } from '#shared/hooks'
import { GroupManagerModal, SidebarResizeHandle } from '#shared/ui'
import { remoteErrorText, type RemoteCopy } from '../../model/copy'
import { mutateRemoteSnippet, saveSnippetAction, type RemoteSnippet, type RemoteSnippetGroup, type SnippetMutation } from '../../model/remoteSnippets'
import { useRemoteSnippets } from '../../model/useRemoteSnippets'
import { RemoteFeedback } from '../RemoteFeedback'
import library from '../RemoteLibrary.module.scss'
import { RemoteSnippetCatalog } from './RemoteSnippetCatalog'
import { EmptySnippetDetail, RemoteSnippetDetail, type SnippetInputTarget } from './RemoteSnippetDetail'
import { RemoteSnippetEditor } from './RemoteSnippetEditor'
import styles from './RemoteSnippets.module.scss'

interface Props {
  client: RemoteClient
  copy: RemoteCopy
  deviceName?: string
  active?: boolean
  manage?: boolean
  target?: SnippetInputTarget
}

export function RemoteSnippetsWorkspace({ client, copy, deviceName, active = true, manage, target }: Props) {
  const { t } = useTranslation()
  const model = useRemoteSnippets(client)
  const detail = model.detail?.value
  const [editor, setEditor] = useState<{ snippet?: RemoteSnippet }>()
  const [groupsOpen, setGroupsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<unknown>()
  const [discard, setDiscard] = useState<{ apply(): void }>()
  const dirty = useRef(false)
  const writing = useRef(false)
  const attempts = useRef(new Map<string, { id: string; startedAt: number }>())
  const browser = useRef<HTMLDivElement>(null)
  const catalog = useRef<HTMLDivElement>(null)
  const reader = useRef<HTMLElement>(null)
  const catalogId = useId()
  const nextFocus = useRef<'reader' | 'catalog' | undefined>(undefined)
  const width = Math.floor(useElementWidth(browser))
  const compact = width > 0 && width < 628
  const resizable = width > 0 && !compact
  const resize = useRafResizablePanelWidth({
    storageKey: 'termous.remote-snippets.catalog-width.v1', defaultWidth: 208, minWidth: 168,
    maxWidth: resizable ? Math.min(336, width - 420) : 336, side: 'left', enabled: resizable,
    targetRef: browser, cssVariableName: '--workspace-sidebar-width',
  })
  const reading = Boolean(editor || model.selected)
  const actionFeedback = actionError ? <RemoteFeedback message={remoteErrorText(copy, actionError)}
    closeLabel={copy.close} onClose={() => setActionError(undefined)} /> : null

  useLayoutEffect(() => {
    if (nextFocus.current === 'reader') reader.current?.focus({ preventScroll: true })
    if (nextFocus.current === 'catalog') catalog.current?.querySelector('input')?.focus({ preventScroll: true })
    nextFocus.current = undefined
  }, [editor, model.selected])

  async function run(action: SnippetMutation) {
    if (!manage || writing.current) return
    writing.current = true
    setBusy(true)
    setActionError(undefined)
    const key = JSON.stringify(action)
    const previous = attempts.current.get(key)
    const attempt = previous ?? { id: crypto.randomUUID(), startedAt: Date.now() }
    try {
      const receipt = await mutateRemoteSnippet(client, action, attempt.id, previous?.startedAt)
      attempts.current.delete(key)
      model.refresh()
      return receipt
    } catch (error) {
      if (error && typeof error === 'object' && 'uncertain' in error && error.uncertain) {
        // 保留同一操作的回执标识。列表刷新或重试时不会重复创建片段。
        if (attempts.current.size < 32 || previous) attempts.current.set(key, attempt)
      } else attempts.current.delete(key)
      setActionError(error)
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  async function saveGroup(name: string, group?: RemoteSnippetGroup) {
    const result = await run({ case: 'saveGroup', value: { id: group?.id, version: group?.version, name, sortOrder: group?.sort_order } })
    if (!result) return
    return { id: result.id, version: result.version, name, sort_order: group?.sort_order ?? 0 }
  }

  function navigate(apply: () => void) {
    if (writing.current) return
    if (dirty.current) setDiscard({ apply })
    else apply()
  }

  function closeEditor() {
    dirty.current = false
    setEditor(undefined)
  }

  function select(id: string) {
    if (!editor && id === model.selected) {
      reader.current?.focus({ preventScroll: true })
      return
    }
    navigate(() => {
      nextFocus.current = id ? 'reader' : 'catalog'
      closeEditor()
      model.select(id)
    })
  }

  function edit(snippet?: RemoteSnippet) {
    navigate(() => {
      dirty.current = false
      nextFocus.current = 'reader'
      setEditor({ snippet })
    })
  }

  return <section className={library.workspace} data-embedded={Boolean(target)} hidden={!active} aria-label={t('snippets.title')}>
    {!target && <header className={library['workspace-header']}>
      <div className={library.heading}>
        <span className={library['heading-mark']}><FileCode2 size={21} strokeWidth={1.65} aria-hidden="true" /></span>
        <div><h1>{t('snippets.title')}</h1>{deviceName && <span title={deviceName}>{deviceName}</span>}</div>
      </div>
      {manage ? <div className={styles['workspace-actions']}>
        <Tooltip title={t('snippets.manageGroups')} trigger={['hover', 'focus']}>
          <Button size="small" type="text" icon={<FolderCog size={16} />} aria-label={t('snippets.manageGroups')}
            disabled={busy || !model.groups} onClick={() => setGroupsOpen(true)} />
        </Tooltip>
        <Button size="small" type="primary" icon={<Plus size={15} />} aria-label={t('snippets.newSnippet')}
          disabled={busy || !model.groups} onClick={() => edit()}><span className={styles['create-label']}>{t('snippets.add')}</span></Button>
      </div> : <span className={library['read-only']}><LockKeyhole size={13} aria-hidden="true" />{copy.readOnly}</span>}
    </header>}
    <div ref={browser} className={library.browser} data-layout={compact ? 'compact' : 'split'} data-reading={reading}>
      <div id={catalogId} ref={catalog} className={library['catalog-pane']}>
        <RemoteSnippetCatalog model={model} copy={copy} onSelect={select} />
      </div>
      {resizable && <SidebarResizeHandle controls={catalogId} resize={resize} />}
      <section ref={reader} className={library.reader} tabIndex={-1} aria-label={detail?.name ?? t('remoteSnippets.detail')}>
        {model.selected && !editor && <div className={library['reader-back']}>
          <Button type="text" size="small" icon={<ArrowLeft size={16} />} onClick={() => select('')}>{t('remoteSnippets.backToList')}</Button>
        </div>}
        {!groupsOpen && actionFeedback && <div className={styles['action-feedback']}>{actionFeedback}</div>}
        {editor && manage ? <div className={styles['editor-pane']}>
          <RemoteSnippetEditor
            key={editor.snippet ? editor.snippet.id + ':' + editor.snippet.version : 'new'} snippet={editor.snippet} groups={model.groups ?? []} busy={busy}
            onCreateGroup={name => saveGroup(name)} onBack={() => navigate(closeEditor)} onDirty={value => { dirty.current = value }}
            onSave={async input => {
              const result = await run(saveSnippetAction(input, editor.snippet))
              if (!result) return
              closeEditor()
              model.select(result.id)
            }}
            onDelete={async () => {
              if (!editor.snippet) return
              const result = await run({ case: 'delete', value: { id: editor.snippet.id, version: editor.snippet.version } })
              if (!result) return
              closeEditor()
              model.select('')
            }} />
        </div>
        : detail ? <RemoteSnippetDetail key={detail.id + ':' + detail.version} client={client} copy={copy} snippet={detail} target={target}
          group={model.groups?.find(group => group.id === detail.group_id)}
          onEdit={manage && model.groups ? () => edit(detail) : undefined} />
        : model.selected ? <div className={library['reader-scroll']}>
          <div className={library.document}>
            {model.detail?.error ? <RemoteFeedback message={remoteErrorText(copy, model.detail.error)}
              action={<Button size="small" onClick={model.refresh}>{copy.retry}</Button>} />
              : <div className={library['document-loading']} role="status" aria-label={copy.loadingResources}><Skeleton active paragraph={{ rows: 4 }} /></div>}
          </div>
        </div>
        : <EmptySnippetDetail />}
      </section>
    </div>
    {groupsOpen && manage ? <GroupManagerModal
      open groups={model.groups ?? []} actionBusy={busy} feedback={actionFeedback}
      title={t('snippets.manageGroups')} addLabel={t('snippets.addGroup')} namePlaceholder={t('snippets.groupNamePlaceholder')}
      emptyLabel={t('snippets.noGroups')} deleteTitle={t('snippets.deleteGroupTitle')} deleteDescription={t('snippets.deleteGroupHint')}
      saveLabel={t('app.save')} cancelLabel={t('app.cancel')} editLabel={t('app.edit')} deleteLabel={t('app.delete')}
      reorderLabel={t('app.reorder')} moveUpLabel={t('app.moveUp')} moveDownLabel={t('app.moveDown')}
      onClose={() => { if (!writing.current) setGroupsOpen(false) }}
      onCreate={name => saveGroup(name)}
      onRename={(id, name) => {
        const group = model.groups?.find(item => item.id === id)
        return group ? saveGroup(name, group) : Promise.resolve(undefined)
      }}
      onDelete={async id => {
        const group = model.groups?.find(item => item.id === id)
        if (!group) return
        const result = await run({ case: 'deleteGroup', value: { id, version: group.version } })
        if (result && model.filters.groupId === id) model.changeFilter({ groupId: '' })
      }} /> : null}
    {discard && <Modal open centered title={t('snippets.discardTitle')} okText={t('snippets.discard')} cancelText={copy.cancel}
      okButtonProps={{ danger: true }} onCancel={() => setDiscard(undefined)} onOk={() => {
        dirty.current = false
        discard.apply()
        setDiscard(undefined)
      }}>
      <p>{t('snippets.discardDescription')}</p>
    </Modal>}
  </section>
}
