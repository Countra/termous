import { Alert, Button, Input, Modal, Popconfirm, type InputRef } from 'antd'
import { Check, FolderClosed, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { NoteGateway, NoteGroup } from '#entities/note'
import styles from './Notes.module.scss'

export function NoteGroupsDialog({api, groups, close, changed}: {
  api: NoteGateway; groups: NoteGroup[]; close: () => void; changed: (removedId?: string) => void
}) {
  const { t } = useTranslation()
  const [edit, setEdit] = useState<NoteGroup>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const groupInput = useRef<InputRef>(null)
  const staleEdit = edit !== undefined && !groups.some(group => group.id === edit.id && group.revision === edit.revision)
  useEffect(() => {
    if (edit) groupInput.current?.focus({cursor: 'all'})
  }, [edit])

  function selectGroup(group?: NoteGroup) {
    setEdit(group)
    setName(group?.name ?? '')
    setError('')
  }

  async function submit(remove?: NoteGroup) {
    if (busy || (!remove && staleEdit)) return
    setBusy(true); setError('')
    try {
      if (remove) await api.removeGroup(remove)
      else await api.saveGroup(name.trim(), edit)
      if (!remove || remove.id === edit?.id) selectGroup()
      changed(remove?.id)
    } catch (reason) { setError(String(reason)); changed() }
    finally { setBusy(false) }
  }
  return <Modal open title={t('notes.manage')} footer={null} width={446} onCancel={() => { if (!busy) close() }}>
    <div className={styles['group-dialog']}>
      <form className={styles['group-form']} onSubmit={event => {
        event.preventDefault()
        if (name.trim()) void submit()
      }}>
        <Input ref={groupInput} disabled={busy} value={name} placeholder={t('notes.groupName')} aria-label={t('notes.groupName')}
          onChange={event => setName(event.target.value)} />
        <Button type="primary" htmlType="submit" loading={busy} icon={edit ? <Check size={14} /> : <Plus size={14} />}
          disabled={!name.trim() || staleEdit}>{t(edit ? 'notes.save' : 'notes.addGroup')}</Button>
        {edit && <Button disabled={busy} type="text" onClick={() => selectGroup()}>{t('notes.cancel')}</Button>}
      </form>
      {groups.length > 0 && <ul className={styles['managed-groups']}>
        {groups.map(group => <li key={group.id} className={styles['group-row']} data-editing={edit?.id === group.id}>
          <FolderClosed size={16} /><span title={group.name}>{group.name}</span>
          <Button disabled={busy} type="text" size="small" aria-label={t('notes.renameGroup', { name: group.name })}
            title={t('notes.edit')} icon={<Pencil size={14} />} onClick={() => selectGroup(group)} />
          <Popconfirm title={t('notes.deleteGroup')} onConfirm={() => submit(group)}>
            <Button disabled={busy} type="text" size="small" danger aria-label={t('notes.removeGroup', { name: group.name })}
              title={t('notes.remove')} icon={<Trash2 size={14} />} />
          </Popconfirm>
        </li>)}
      </ul>}
      {staleEdit ? <Alert type="warning" title={t('notes.groupChanged')} /> : error && <Alert type="error" title={error} />}
    </div>
  </Modal>
}
