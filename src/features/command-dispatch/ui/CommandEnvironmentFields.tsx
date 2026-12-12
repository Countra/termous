import { Button, Input, Select } from 'antd'
import { Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Session } from '#entities/session'
import type { EnvironmentDraft } from '../model/commandEnvironment'
import styles from './CommandEnvironment.module.scss'

interface Props {
  target: Session
  value: EnvironmentDraft
  onChange: (value: EnvironmentDraft) => void
  disabled: boolean
}

export function CommandEnvironmentFields({ target, value, onChange, disabled }: Props) {
  const { t } = useTranslation()
  const windows = target.ssh_runtime?.platform === 'windows'
  const edit = (index: number, update: Partial<EnvironmentDraft['variables'][number]>) => {
    onChange({ ...value, variables: value.variables.map((row, i) => i === index ? { ...row, ...update } : row) })
  }
  return <>
    <div className={styles.fields}>
      <label>{t('commandDispatch.environment.cwd')}
        <Input value={value.cwd} autoComplete="off" disabled={disabled} placeholder={windows ? 'C:\\Projects' : '/srv/project'}
          onChange={event => onChange({ ...value, cwd: event.target.value })} />
      </label>
      <label>Shell
        <Select value={value.shell} disabled={disabled} aria-label="Shell"
          onChange={shell => onChange({ ...value, shell })}
          options={[{ label: t('commandDispatch.environment.defaultShell'), value: '' },
            ...(target.ssh_runtime?.tools?.shells ?? []).map(shell => ({ value: shell, label: shell }))]} />
      </label>
    </div>
    <label>{t('commandDispatch.environment.paths')}
      <Input.TextArea disabled={disabled} value={value.paths} autoComplete="off" spellCheck={false}
        autoSize={{ minRows: 2, maxRows: 4 }} placeholder={windows ? 'C:\\Tools\\bin' : '/opt/tools/bin'}
        onChange={event => onChange({ ...value, paths: event.target.value })} />
    </label>
    <div className={styles.row}>
      <strong className={styles.flex}>{t('commandDispatch.environment.variables')}</strong>
      <Button size="small" type="text" disabled={disabled || value.variables.length >= 64} icon={<Plus size={14} />}
        onClick={() => onChange({ ...value, variables: [...value.variables, { name: '', value: '' }] })}>
        {t('commandDispatch.environment.add')}
      </Button>
    </div>
    {value.variables.map((row, index) => <div className={styles.row} key={index}>
      <Input autoComplete="off" spellCheck={false} className={styles.key} disabled={disabled} value={row.name}
        aria-label={t('commandDispatch.environment.key')} placeholder={t('commandDispatch.environment.key')}
        onChange={event => edit(index, { name: event.target.value })} />
      <Input.Password autoComplete="new-password" disabled={disabled} className={styles.flex} value={row.value}
        aria-label={t('commandDispatch.environment.value')} placeholder={t('commandDispatch.environment.value')}
        onChange={event => edit(index, { value: event.target.value })} />
      <Button type="text" disabled={disabled} aria-label={t('app.delete')} icon={<X size={15} />}
        onClick={() => onChange({ ...value, variables: value.variables.filter((_item, i) => index !== i) })} />
    </div>)}
  </>
}
