import { Input } from 'antd'
import { ChevronRight, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { noteResourceKey, type NoteDraft, type NoteReference, type NoteResource, type NoteGroup } from '#entities/note'
import { SelectControl } from '#shared/ui'
import styles from './Notes.module.scss'
import { NoteDocumentEditor } from './NoteDocumentEditor'

export function NoteEditor({ draft, groups, resources, busy, change }: {
  draft: NoteDraft; groups: NoteGroup[]; resources: NoteResource[]; busy: boolean
  change: (value: NoteDraft) => void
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
  const group = groups.find(item => item.id === draft.group_id)
  const groupName = group?.name ?? t(draft.group_id ? 'notes.missingGroup' : 'notes.ungrouped')

  return (
    <fieldset className={styles.editor} disabled={busy}>
      <input type="text" className={styles['editor-title']} autoFocus
        aria-label={t('notes.name')} placeholder={t('notes.titlePlaceholder')}
        value={draft.title} onChange={event => set('title', event.target.value)} />
      <details className={styles['note-properties']}>
        <summary>
          <SlidersHorizontal size={16} /><span>{t('notes.editor.properties')}</span>
          {draft.group_id && <small title={groupName}>{groupName}</small>}
          <ChevronRight size={14} className={styles.chevron} />
        </summary>
        <div className={styles['property-fields']}>
          <div className={styles.pair}>
            <label>{t('notes.group')}
              <SelectControl disabled={busy} aria-label={t('notes.group')} value={draft.group_id || ''} options={[
                {value: '', label: t('notes.ungrouped')},
                ...(draft.group_id && !group ? [{value: draft.group_id, label: groupName}] : []),
                ...groups.map(item => ({value: item.id, label: item.name})),
              ]} onChange={id => set('group_id', id)} />
            </label>
            <label>{t('notes.tags')}
              <SelectControl<string[]> disabled={busy} aria-label={t('notes.tags')} mode="tags" value={draft.tags}
                tokenSeparators={[',', '，']} onChange={tags => set('tags', tags)} />
            </label>
          </div>
          <label>{t('notes.resource')}
            <SelectControl<string[]> disabled={busy} aria-label={t('notes.resource')} mode="multiple"
              value={draft.references.map(noteResourceKey)} showSearch={{optionFilterProp: 'label'}} options={options}
              onChange={(keys: string[]) => set('references', keys.flatMap(key => {
                const item = draft.references.find(ref => noteResourceKey(ref) === key) ?? linked.get(key)
                return item ? [{kind: item.kind, id: item.id, scheme: item.scheme, path: item.path}] : []
              }))} />
          </label>
          {draft.references.filter(ref => ref.kind === 'forward_profile').map(ref => (
            <div className={styles['forward-link']} key={ref.id}>
              <strong>{linked.get(noteResourceKey(ref))?.label ?? ref.id}</strong>
              <div className={styles.pair}>
                <label>{t('notes.scheme')}
                  <SelectControl<'' | 'http' | 'https'> disabled={busy} value={ref.scheme ?? ''} aria-label={t('notes.scheme')}
                    options={(['', 'http', 'https'] as const).map(value => ({value, label: value || t('notes.noLink')}))}
                    onChange={scheme => updateRef(noteResourceKey(ref), {
                      scheme: scheme || undefined,
                      path: scheme ? ref.path || '/' : undefined,
                    })} />
                </label>
                {ref.scheme && <label>{t('notes.path')}
                  <Input value={ref.path} placeholder="/" onChange={e => updateRef(noteResourceKey(ref), {path: e.target.value})} />
                </label>}
              </div>
            </div>
          ))}
        </div>
      </details>
      <NoteDocumentEditor value={draft.body} resources={resources} disabled={busy} onChange={body => set('body', body)} />
    </fieldset>
  )
}
