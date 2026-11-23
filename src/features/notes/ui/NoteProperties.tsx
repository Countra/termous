import { useTranslation } from 'react-i18next'
import { noteResourceKey, type NoteDraft, type NoteGroup, type NoteResource } from '#entities/note'
import { SelectControl } from '#shared/ui'
import styles from './NoteDetails.module.scss'

type Properties = Pick<NoteDraft, 'group_id' | 'tags' | 'references'>

export function NoteProperties({ draft, groups, resources, busy, change }: {
  draft: Properties; groups: NoteGroup[]; resources: NoteResource[]; busy: boolean
  change: (patch: Partial<Properties>) => void
}) {
  const { t } = useTranslation()
  const linked = new Map(resources.map(resource => [noteResourceKey(resource), resource]))
  const options = resources.map(resource => ({value: noteResourceKey(resource), label: `${t(`notes.${resource.kind}`)} · ${resource.label}`}))
  for (const ref of draft.references) {
    if (!linked.has(noteResourceKey(ref))) options.push({value: noteResourceKey(ref), label: `${t('notes.missing')} · ${ref.id}`})
  }
  const missingGroup = draft.group_id && !groups.some(item => item.id === draft.group_id)

  function selectReferences(keys: string[]) {
    const references = keys.flatMap(key => {
      const resource = linked.get(key) ?? draft.references.find(ref => noteResourceKey(ref) === key)
      return resource ? [{kind: resource.kind, id: resource.id}] : []
    })
    change({references})
  }

  return (
    <fieldset className={styles.properties} disabled={busy}>
      <div className={styles['property-section']}>
        <label>{t('notes.group')}
          <SelectControl disabled={busy} aria-label={t('notes.group')} value={draft.group_id || ''} options={[
            {value: '', label: t('notes.ungrouped')},
            ...(missingGroup ? [{value: draft.group_id, label: t('notes.missingGroup')}] : []),
            ...groups.map(item => ({value: item.id, label: item.name})),
          ]} onChange={group_id => change({group_id})} />
        </label>
        <label>{t('notes.tags')}
          <SelectControl<string[]> disabled={busy} aria-label={t('notes.tags')} mode="tags" value={draft.tags}
            placeholder={t('notes.addTags')} tokenSeparators={[',', '，']} onChange={tags => change({tags})} />
        </label>
      </div>
      <div className={styles['property-section']}>
        <label>{t('notes.resource')}
          <SelectControl<string[]> disabled={busy} aria-label={t('notes.resource')} mode="multiple"
            placeholder={t('notes.chooseResources')} value={draft.references.map(noteResourceKey)}
            showSearch={{optionFilterProp: 'label'}} options={options} onChange={selectReferences} />
        </label>
      </div>
    </fieldset>
  )
}
