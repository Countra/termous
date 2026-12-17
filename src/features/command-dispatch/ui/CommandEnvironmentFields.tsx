import { Button, Input } from 'antd'
import { Folder, Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import { environmentCapabilities, type EnvironmentDraft, type EnvironmentTarget } from '../model/commandEnvironment'
import styles from './CommandEnvironment.module.scss'

interface Props {
  target: EnvironmentTarget
  value: EnvironmentDraft
  onChange: (value: EnvironmentDraft) => void
  disabled: boolean
}

export function CommandEnvironmentFields({ target, value, onChange, disabled }: Props) {
  const { t } = useTranslation()
  const { platform, shells } = environmentCapabilities(target)
  const windows = platform === 'windows'
  const edit = (index: number, update: Partial<EnvironmentDraft['variables'][number]>) => {
    onChange({ ...value, variables: value.variables.map((row, i) => i === index ? { ...row, ...update } : row) })
  }
  return <>
    <div className={styles.fields}>
      <label>{t('commandDispatch.environment.cwd')}
        <Input prefix={<Folder size={14} aria-hidden="true" />} value={value.cwd} autoComplete="off" disabled={disabled} placeholder={windows ? 'C:\\Projects' : '/srv/project'}
          onChange={event => onChange({ ...value, cwd: event.target.value })} />
      </label>
      <label>Shell
        <SelectControl value={value.shell} disabled={disabled} aria-label="Shell"
          onChange={shell => onChange({ ...value, shell })}
          options={[{ label: t('commandDispatch.environment.defaultShell'), value: '' },
            ...shells.map(shell => ({ value: shell, label: shell }))]} />
      </label>
    </div>
    <label>
      <span className={styles['path-label']}>
        {t('commandDispatch.environment.paths')}
        <small aria-hidden="true">{t('commandDispatch.environment.pathsHint')}</small>
      </span>
      <Input.TextArea aria-description={t('commandDispatch.environment.pathsHint')} disabled={disabled} value={value.paths} autoComplete="off" spellCheck={false}
        autoSize={{ minRows: 2, maxRows: 4 }} placeholder={windows ? 'C:\\Tools\\bin' : '/opt/tools/bin'}
        onChange={event => onChange({ ...value, paths: event.target.value })} />
    </label>
    <div className={styles.variables} data-empty={!value.variables.length}>
      <strong className={styles.flex}>{t('commandDispatch.environment.variables')}</strong>
      <Button size="small" type={value.variables.length ? 'text' : 'dashed'} disabled={disabled || value.variables.length >= 64} icon={<Plus size={14} />}
        onClick={() => onChange({ ...value, variables: [...value.variables, { name: '', value: '' }] })}>
        {t('commandDispatch.environment.add')}
      </Button>
    </div>
    {value.variables.map((row, index) => <div className={styles.row} key={index}>
      <Input autoFocus={!row.name && index === value.variables.length - 1} autoComplete="off" spellCheck={false}
        className={styles.key} disabled={disabled} value={row.name}
        aria-label={t('commandDispatch.environment.key')} aria-required="true"
        placeholder={t('commandDispatch.environment.missingVariableName')}
        onChange={event => edit(index, { name: event.target.value })} />
      {/* 增删变量后重置显示状态，避免相邻变量沿用原位置的明文开关。 */}
      <Input.Password key={value.variables.length} autoComplete="new-password" disabled={disabled} className={styles.flex} value={row.value}
        aria-label={t('commandDispatch.environment.value')} placeholder={t('commandDispatch.environment.value')}
        onChange={event => edit(index, { value: event.target.value })} />
      <Button type="text" disabled={disabled} aria-label={t('app.delete')} icon={<X size={15} />}
        onClick={() => onChange({ ...value, variables: value.variables.filter((_item, i) => index !== i) })} />
    </div>)}
  </>
}
