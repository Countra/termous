import { Alert, Button, Input, Modal, Skeleton, type InputRef } from 'antd'
import { Check, FolderClosed, FolderCog, GripVertical, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { NoteGateway, NoteGroup } from '#entities/note'
import { ConfirmDialog, modalSurfaceStyles } from '#shared/ui'
import { useNoteGroupDrag } from '../model/useNoteGroupDrag'
import type { MoveNoteGroup } from '../model/useNoteGroupOrder'
import styles from './NoteGroupsDialog.module.scss'

interface NoteGroupsDialogProps extends Pick<NoteGateway, 'saveGroup' | 'removeGroup'> {
  groups: NoteGroup[]
  loading: boolean
  catalogError: string
  moveGroup: MoveNoteGroup
  close: () => void
  changed: (removedId?: string) => void
}

type GroupOperation = 'create' | 'rename' | 'remove'

export function NoteGroupsDialog({saveGroup, removeGroup, groups, loading, catalogError, moveGroup, close, changed}: NoteGroupsDialogProps) {
  const { t } = useTranslation()
  const [newName, setNewName] = useState('')
  const [edit, setEdit] = useState<{group: NoteGroup; name: string}>()
  const [removal, setRemoval] = useState<{group: NoteGroup; open: boolean}>()
  const [operation, setOperation] = useState<GroupOperation>()
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const createInput = useRef<InputRef>(null)
  const renameInput = useRef<InputRef>(null)
  const removeTrigger = useRef<HTMLElement>(null)
  const restoreFocus = useRef<string>(undefined)
  const actionId = useId()
  const editGroup = edit?.group
  const latestGroup = editGroup && groups.find(group => group.id === editGroup.id)
  const stale = editGroup !== undefined && latestGroup?.revision !== editGroup.revision
  const busy = operation !== undefined
  const drag = useNoteGroupDrag(groups, busy || Boolean(edit || removal), moveGroup)
  const visibleGroups = editGroup && !latestGroup ? [...groups, editGroup] : groups

  useEffect(() => {
    if (editGroup) {
      renameInput.current?.focus({cursor: 'all'})
    } else if (restoreFocus.current) {
      const action = document.getElementById(`${actionId}-${restoreFocus.current}`)
      if (action) action.focus()
      else createInput.current?.focus()
      restoreFocus.current = undefined
    }
  }, [actionId, editGroup])

  useEffect(() => {
    const trigger = removeTrigger.current
    if (!trigger || removal || busy) return
    removeTrigger.current = null
    if (trigger.isConnected) trigger.focus()
    else createInput.current?.focus()
  }, [busy, removal])

  function startRename(group: NoteGroup) {
    setEdit({group, name: group.name})
    setError('')
  }

  function finishRename(id: string) {
    restoreFocus.current = id
    setEdit(undefined)
    setError('')
  }

  function closeRemoval() {
    setRemoval(current => current && {...current, open: false})
  }

  async function mutate(kind: GroupOperation, apply: () => Promise<string | void>) {
    if (inFlight.current) return
    inFlight.current = true
    setOperation(kind)
    setError('')
    try {
      const removedId = await apply()
      changed(removedId || undefined)
    } catch (reason) {
      setError(String(reason))
      changed()
    } finally {
      inFlight.current = false
      setOperation(undefined)
    }
  }

  function create() {
    const name = newName.trim()
    if (!name) return
    void mutate('create', async () => {
      await saveGroup(name)
      setNewName('')
    })
  }

  function rename() {
    const name = edit?.name.trim()
    if (!edit || !name || stale || name === edit.group.name) return
    void mutate('rename', async () => {
      await saveGroup(name, edit.group)
      finishRename(edit.group.id)
    })
  }

  return <>
    <Modal open centered width={488} footer={null} rootClassName={modalSurfaceStyles.root}
      closable={!busy} keyboard={!busy} mask={{closable: !busy}}
      onCancel={() => { if (!inFlight.current) close() }}
      title={<span className={styles.title}>
        <span className={styles['title-icon']}><FolderCog size={18} aria-hidden="true" /></span>
        {t('notes.manage')}
      </span>}>
      <div className={styles.content}>
        <form className={styles.create} onSubmit={event => { event.preventDefault(); create() }}>
          <Input ref={createInput} readOnly={busy} value={newName} placeholder={t('notes.groupName')}
            aria-label={t('notes.groupName')} onChange={event => setNewName(event.target.value)} />
          <Button type="primary" htmlType="submit" icon={<Plus size={16} aria-hidden="true" />}
            disabled={busy || !newName.trim()} loading={operation === 'create'}>{t('notes.addGroup')}</Button>
        </form>
        {stale ? <Alert showIcon type="warning" title={t(latestGroup ? 'notes.groupChanged' : 'notes.groupRemoved')}
          action={latestGroup && <Button type="text" size="small" disabled={busy}
            onClick={() => startRename(latestGroup)}>{t('notes.reloadGroup')}</Button>} />
          : error ? <Alert showIcon type="error" title={error} />
            : catalogError && <Alert showIcon type="warning" title={catalogError}
              action={<Button type="text" size="small" onClick={() => changed()}>{t('notes.retry')}</Button>} />}
        {visibleGroups.length ? <section className={styles.catalog} aria-label={t('notes.collections')}>
          <div className={styles['catalog-heading']}>
            <span>{t('notes.groupCount', {count: groups.length})}</span>
            {drag.enabled && <span className={styles['order-hint']}>
              <GripVertical size={13} aria-hidden="true" />{t('notes.groupOrderHint')}
            </span>}
          </div>
          <ul className={styles.list}>
            {visibleGroups.map(group => {
              const editing = edit?.group.id === group.id
              return <li key={group.id} className={styles.row} data-editing={editing || undefined} {...drag.rowProps(group.id)}>
                {drag.enabled && <button type="button" className={styles.grip}
                  aria-label={t('notes.reorderGroup', {name: group.name})} title={t('notes.groupOrderKeys')}
                  {...drag.gripProps(group.id)}>
                  <GripVertical size={16} aria-hidden="true" />
                </button>}
                <FolderClosed className={styles['group-icon']} size={16} aria-hidden="true" />
                {editing ? <form className={styles['rename-form']}
                  onSubmit={event => { event.preventDefault(); rename() }}
                  onKeyDown={event => {
                    if (event.key !== 'Escape' || event.nativeEvent.isComposing || busy) return
                    event.preventDefault()
                    event.stopPropagation()
                    finishRename(group.id)
                  }}>
                  <Input ref={renameInput} size="small" readOnly={busy} aria-label={t('notes.newGroupName')}
                    value={edit.name} onChange={event => setEdit({...edit, name: event.target.value})} />
                  <Button type="text" htmlType="submit" className={styles.action} aria-label={t('notes.save')} title={t('notes.save')}
                    icon={<Check size={16} aria-hidden="true" />} loading={operation === 'rename'}
                    disabled={busy || stale || !edit.name.trim() || edit.name.trim() === edit.group.name} />
                  <Button type="text" className={styles.action} aria-label={t('notes.cancel')} title={t('notes.cancel')}
                    icon={<X size={15} aria-hidden="true" />} disabled={busy} onClick={() => finishRename(group.id)} />
                </form> : <>
                  <span className={styles.name} title={group.name}>{group.name}</span>
                  <div className={styles.actions}>
                    <Button id={`${actionId}-${group.id}`} type="text" className={styles.action}
                      aria-label={t('notes.renameGroup', {name: group.name})} title={t('notes.edit')}
                      icon={<Pencil size={15} aria-hidden="true" />} disabled={busy || Boolean(edit)} onClick={() => startRename(group)} />
                    <Button type="text" danger className={`${styles.action} ${styles['remove-action']}`}
                      aria-label={t('notes.removeGroup', {name: group.name})}
                      title={t('notes.remove')} icon={<Trash2 size={15} aria-hidden="true" />} disabled={busy || Boolean(edit || removal)}
                      onClick={event => {
                        removeTrigger.current = event.currentTarget
                        setRemoval({group, open: true})
                      }} />
                  </div>
                </>}
              </li>
            })}
          </ul>
        </section> : loading ? <Skeleton active title={false} paragraph={{rows: 2}} />
          : !catalogError && <div className={styles.empty}>
            <FolderClosed size={22} strokeWidth={1.5} aria-hidden="true" />
            <span>{t('notes.noGroups')}</span>
          </div>}
      </div>
    </Modal>
    {removal && <ConfirmDialog open={removal.open} danger title={t('notes.removeGroup', {name: removal.group.name})}
      description={t('notes.deleteGroupDescription')} confirmLabel={t('notes.remove')} cancelLabel={t('notes.cancel')}
      confirmLoading={operation === 'remove'} onCancel={closeRemoval} onAfterClose={() => setRemoval(undefined)}
      onConfirm={() => {
        if (!removal.open) return
        void mutate('remove', async () => {
          try {
            await removeGroup(removal.group)
            return removal.group.id
          } finally {
            closeRemoval()
          }
        })
      }} />}
  </>
}
