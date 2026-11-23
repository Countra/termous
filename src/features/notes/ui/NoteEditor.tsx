import { Alert, Button, Input, Select } from 'antd'
import { useTranslation } from 'react-i18next'
import { noteResourceKey, type NoteDraft, type NoteReference, type NoteResource, type NoteGroup } from '#entities/note'
import styles from './Notes.module.scss'
import { NoteDocumentEditor } from './NoteDocumentEditor'

export function NoteEditor({ draft, groups, resources, busy, conflict, error, change, save, cancel }: {
  draft: NoteDraft; groups: NoteGroup[]; resources: NoteResource[]; busy: boolean; conflict: boolean; error: string
  change: (value: NoteDraft) => void; save: (copy?: boolean) => void; cancel: () => void
}) {
  const { t } = useTranslation()
  const set = <K extends keyof NoteDraft>(key: K, value: NoteDraft[K]) => change({ ...draft, [key]: value })
  const updateRef = (key: string, value: Partial<NoteReference>) =>
    set('references', draft.references.map(ref => noteResourceKey(ref) === key ? { ...ref, ...value } : ref))
  const linked = new Map(resources.map(resource => [noteResourceKey(resource), resource]))
  const options = resources.map(resource => ({value: noteResourceKey(resource), label: `${t(`notes.${resource.kind}`)} · ${resource.label}`}))
  for (const ref of draft.references) {
    if (!linked.has(noteResourceKey(ref))) options.push({ value: noteResourceKey(ref), label: `${t('notes.missing')} · ${ref.id}` })
  }
  return <fieldset className={styles.editor} disabled={busy}>
    <label>{t('notes.name')}<Input value={draft.title} autoFocus onChange={e => set('title', e.target.value)} /></label>
    <NoteDocumentEditor value={draft.body} resources={resources} disabled={busy} onChange={body => set('body', body)} />
    <details className={styles['editor-properties']}>
    <summary>{t('notes.editor.properties')}</summary>
    <div className={styles.pair}>
      <label>{t('notes.group')}<Select disabled={busy} value={draft.group_id || ''} options={[{value: '', label: t('notes.ungrouped')},
        ...(draft.group_id && !groups.some(group => group.id === draft.group_id) ? [{value: draft.group_id, label: t('notes.missingGroup')}] : []),
        ...groups.map(g => ({value: g.id, label: g.name}))]} onChange={id => set('group_id', id)} /></label>
      <label>{t('notes.tags')}<Select disabled={busy} mode="tags" value={draft.tags} tokenSeparators={[',', '，']} onChange={tags => set('tags', tags)} /></label>
    </div>
    <label>{t('notes.resource')}<Select disabled={busy} mode="multiple" value={draft.references.map(noteResourceKey)} showSearch={{optionFilterProp: 'label'}} options={options}
      onChange={(keys: string[]) => set('references', keys.flatMap(key => {
        const item = draft.references.find(ref => noteResourceKey(ref) === key) ?? linked.get(key)
        return item ? [{kind: item.kind, id: item.id, scheme: item.scheme, path: item.path}] : []
      }))} /></label>
    {draft.references.filter(ref => ref.kind === 'forward_profile').map(ref =>
      <div className={styles['forward-link']} key={ref.id}>
        <strong>{linked.get(noteResourceKey(ref))?.label ?? ref.id}</strong>
        <div className={styles.pair}><label>{t('notes.scheme')}<Select<'' | 'http' | 'https'> disabled={busy} value={ref.scheme ?? ''} options={(['', 'http', 'https'] as const).map(value => ({value, label: value || t('notes.noLink')}))}
          onChange={scheme => updateRef(noteResourceKey(ref), {scheme: scheme || undefined, path: scheme ? ref.path || '/' : undefined})} /></label>
          {ref.scheme && <label>{t('notes.path')}<Input value={ref.path} placeholder="/" onChange={e => updateRef(noteResourceKey(ref), {path: e.target.value})} /></label>}</div>
      </div>)}
    </details>
    {error && <Alert type="error" title={conflict ? t('notes.conflict') : error} showIcon />}
    <div className={styles.actions}>
      <Button type="primary" loading={busy} disabled={!draft.title.trim() || conflict} onClick={() => save()}>{t('notes.save')}</Button>
      {conflict && <Button onClick={() => save(true)}>{t('notes.saveCopy')}</Button>}
      <Button type="text" onClick={cancel}>{t('notes.cancel')}</Button>
    </div>
  </fieldset>
}
