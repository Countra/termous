import { Alert, Button, Input, Modal, Popconfirm } from 'antd'
import { Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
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
  async function submit(remove?: NoteGroup) {
    if (busy) return
    setBusy(true); setError('')
    try {
      if (remove) await api.removeGroup(remove)
      else await api.saveGroup(name.trim(), edit)
      setEdit(undefined); setName(''); changed(remove?.id)
    } catch (reason) { setError(String(reason)); changed() }
    finally { setBusy(false) }
  }
  return <Modal open title={t('notes.manage')} footer={null} onCancel={() => { if (!busy) close() }}>
    <div className={styles['group-dialog']}>
      {groups.map(group => <div key={group.id} className={styles['group-row']}>
        <span>{group.name}</span><Button disabled={busy} type="text" size="small" aria-label={t('notes.edit')} icon={<Pencil size={14} />} onClick={() => {setEdit(group); setName(group.name)}} />
        <Popconfirm title={t('notes.deleteGroup')} onConfirm={() => submit(group)}><Button disabled={busy} type="text" size="small" danger aria-label={t('notes.remove')} icon={<Trash2 size={14} />} /></Popconfirm>
      </div>)}
      <div className={styles.actions}><Input disabled={busy} value={name} placeholder={t('notes.groupName')} aria-label={t('notes.groupName')} onChange={e => setName(e.target.value)} onPressEnter={() => { if (name.trim()) void submit() }} />
        <Button loading={busy} icon={edit ? <Check size={14} /> : <Plus size={14} />} disabled={!name.trim()} onClick={() => void submit()}>{t(edit ? 'notes.save' : 'notes.addGroup')}</Button>
        {edit && <Button disabled={busy} type="text" onClick={() => {setEdit(undefined); setName('')}}>{t('notes.cancel')}</Button>}
      </div>
      {error && <Alert type="error" title={error} />}
    </div>
  </Modal>
}
