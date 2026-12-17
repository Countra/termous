import { Button } from 'antd'
import { History } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { settingsErrorCode, useSettingsModule } from '#entities/settings'
import { SettingsNumberInput } from '#shared/ui'
import { SettingsField, SettingsGroup } from '../controls/SettingsGroup'
import styles from '../controls/SettingsGroup.module.scss'

const MAX_HISTORY_VERSIONS = 200

function validLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_HISTORY_VERSIONS
}

export function WorkflowHistorySettings({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  const module = useSettingsModule('desktop_workflow_history', { refreshOnFocus: true })
  const confirmed = module.snapshot?.value.max_history_versions
  const [draft, setDraft] = useState<{ value: number | null; revision: number }>()
  const saving = useRef(false)
  const locked = disabled || module.busy || !module.available || !validLimit(confirmed) || module.snapshot?.state.status === 'unavailable'
  const invalid = !!draft && !validLimit(draft.value)
  const conflict = settingsErrorCode(module.error) === 'SETTINGS_REVISION_CONFLICT'
  const save = async () => {
    if (locked || saving.current || !draft || !validLimit(draft.value)) return
    if (draft.value === confirmed && !conflict) {
      setDraft(undefined)
      return
    }
    saving.current = true
    try {
      if (await module.update({ max_history_versions: draft.value }, draft.revision)) {
        setDraft(current => current === draft ? undefined : current)
      }
    } finally {
      saving.current = false
    }
  }
  return <SettingsGroup title={t('desktopWorkflow.versionHistory.settingsTitle')} icon={<History size={16} aria-hidden />}>
    <SettingsField htmlFor={id} descriptionId={`${id}-hint`} label={t('desktopWorkflow.versionHistory.settingsLabel')}
      description={t('desktopWorkflow.versionHistory.settingsHint', { max: MAX_HISTORY_VERSIONS })}
      control={<SettingsNumberInput id={id} disabled={locked} value={draft ? draft.value : validLimit(confirmed) ? confirmed : null}
        changeOnBlur={false} step={1} aria-valuemin={0} aria-valuemax={MAX_HISTORY_VERSIONS}
        aria-describedby={`${id}-hint ${id}-status`} aria-invalid={invalid || undefined} status={invalid || module.error ? 'error' : undefined}
        onChange={value => setDraft(current => ({ value, revision: current?.revision ?? module.snapshot!.revision }))}
        onBlur={() => void save()} onPressEnter={() => void save()} />}>
      <div id={`${id}-status`} aria-live="polite">
        {invalid ? <p className={styles.error}>{t('desktopWorkflow.versionHistory.settingsInvalid', { max: MAX_HISTORY_VERSIONS })}</p> : module.error ? <p className={styles.error}>
          {t(conflict ? 'settings.conflict' : 'desktopWorkflow.versionHistory.settingsFailed')}
          <Button size="small" type="link" disabled={disabled || module.busy} onClick={() => {
            if (conflict || !draft) void module.refresh().then(value => { if (value) setDraft(undefined) })
            else void save()
          }}>{t('app.retry')}</Button>
        </p> : null}
      </div>
    </SettingsField>
  </SettingsGroup>
}
