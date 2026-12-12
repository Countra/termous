import { Button, Modal, Popconfirm, Radio, Select } from 'antd'
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { describeCommandEnvironment } from '#common/contracts'
import { sessionCommandMode, type Session } from '#entities/session'
import { environmentSessionKey, supportsMode, type DispatchMode } from '../model/commandEnvironment'
import type { useCommandEnvironment } from '../model/useCommandEnvironment'
import { CommandEnvironmentEditor } from './CommandEnvironmentEditor'
import styles from './CommandEnvironment.module.scss'

interface PickerProps {
  environment: ReturnType<typeof useCommandEnvironment>
  targets: Session[]
  resolveTitle: (session: Session) => string
  disabled: boolean
}

export function CommandEnvironmentPicker(props: PickerProps) {
  const { environment, targets, disabled } = props
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const first = targets[0] && environment.contexts.get(environmentSessionKey(targets[0]))
  const label = environment.mode !== 'configured' ? t(`commandDispatch.environment.${environment.mode}`)
    : first && targets.length === 1 ? first.name || t('commandDispatch.environment.temporary')
    : t('commandDispatch.environment.coverage', { count: environment.contexts.size, total: targets.length })
  return <>
    <button type="button" className={styles.trigger} disabled={disabled || !targets.length}
      aria-label={t('commandDispatch.environment.title')} title={label} aria-haspopup="dialog" aria-expanded={open}
      data-active={environment.mode !== 'auto'} onClick={() => setOpen(true)}>
      <SlidersHorizontal size={14} aria-hidden="true" /><span>{label}</span>
    </button>
    {open && !!targets.length && <EnvironmentDialog key={JSON.stringify(targets.map(environmentSessionKey))}
      {...props} onClose={() => setOpen(false)} />}
  </>
}

const modes = ['auto', 'interactive', 'isolated', 'configured'] as const

function EnvironmentDialog({ targets, environment, resolveTitle, onClose }: PickerProps & { onClose: () => void }) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<DispatchMode>(environment.mode)
  const [busy, setBusy] = useState(false)
  const [id, setId] = useState(() => targets.find(target => !environment.contexts.has(environmentSessionKey(target)))?.id)
  const current = targets.find(target => target.id === id) ?? targets[0]!
  const context = environment.contexts.get(environmentSessionKey(current))
  const next = targets.find(target => target !== current && !environment.contexts.has(environmentSessionKey(target)))
  const supported = (option: DispatchMode) => targets.every(target => supportsMode(target, option))
  const defaults = new Set(targets.map(target => sessionCommandMode(target.ssh_runtime)))
  const defaultMode = defaults.size === 1 && defaults.has('interactive') ? 'interactive'
    : defaults.size === 1 && defaults.has('isolated') ? 'isolated' : 'auto'

  return <Modal centered open width={580} title={t('commandDispatch.environment.title')} onCancel={onClose}
    mask={{ closable: false }} keyboard={!busy} closable={!busy} footer={null}>
    <div className={styles.content}>
      <Radio.Group buttonStyle="solid" optionType="button" value={mode} disabled={busy}
        aria-label={t('commandDispatch.environment.mode')} onChange={event => setMode(event.target.value)}
        options={modes.map(value => ({ value, label: t(`commandDispatch.environment.${value}`), disabled: !supported(value) }))} />
      <p className={styles.hint}>{t(`commandDispatch.environment.hint.${mode === 'auto' ? defaultMode : mode}`)}</p>
      {!supported(mode) && <div role="alert" className={styles.error}>{t('commandDispatch.environment.unsupported')}</div>}
      {mode !== 'configured' ? <div className={styles.actions}>
        <Button onClick={onClose}>{t('app.cancel')}</Button>
        <Button type="primary" disabled={!supported(mode)} onClick={() => { environment.setDefault(mode); onClose() }}>
          {t('commandDispatch.environment.apply')}
        </Button>
      </div> : <>
        <div className={styles.row}>
          <strong>{t('commandDispatch.environment.target')}</strong>
          <Select value={current.id} className={styles.flex} disabled={busy}
            aria-label={t('commandDispatch.environment.target')} onChange={setId}
            options={targets.map(target => ({
              value: target.id,
              label: (environment.contexts.has(environmentSessionKey(target)) ? '✓ ' : '') + resolveTitle(target),
            }))} />
          {targets.length > 1 && <small>{t('commandDispatch.environment.coverage', { count: environment.contexts.size, total: targets.length })}</small>}
        </div>
        {context && <div className={`${styles.active} ${styles.row}`}>
          <span className={styles.flex}>{t('commandDispatch.environment.applied')} · {describeCommandEnvironment(context, t('commandDispatch.environment.temporary'))}</span>
          <Popconfirm title={t('commandDispatch.environment.confirmClose')} onConfirm={() => environment.closeSelected(context)}
            okText={t('app.close')} cancelText={t('app.cancel')} okButtonProps={{ danger: true }}>
            <Button size="small" disabled={busy}>{t('commandDispatch.environment.close')}</Button>
          </Popconfirm>
        </div>}
        {supported(mode) && <CommandEnvironmentEditor key={environmentSessionKey(current)} target={current}
          busy={busy} setBusy={setBusy} hasNext={!!next} onClose={onClose} onDiscard={environment.close}
          onPresetChanged={environment.clearPreset} onApply={value => {
            environment.setContext(current, value)
            if (next) setId(next.id)
            else onClose()
          }} />}
      </>}
    </div>
  </Modal>
}
