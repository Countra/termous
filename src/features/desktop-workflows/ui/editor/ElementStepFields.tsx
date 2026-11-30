import { Button, Input, Switch } from 'antd'
import { ScanLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ElementStep, Step } from '#entities/desktop-workflow'
import styles from '../shared/WorkflowForms.module.scss'

export function ElementStepFields({ step, onChange, onPick }: {
  step: Step; onChange: (step: Step) => void; onPick?: () => void
}) {
  const { t } = useTranslation()
  const write = step.kind === 'element.set_value'
  const element = step.element ?? { selector: { role: write ? 'textfield' : '', name: '' } }
  const update = (patch: Partial<ElementStep>) => onChange({ ...step, element: { ...element, ...patch } })
  const { selector } = element
  return <>
    {onPick && <Button icon={<ScanLine size={15} />} onClick={onPick}>{t('desktopWorkflow.elements.pick')}</Button>}
    <label>{t('desktopWorkflow.elements.role')}<Input value={selector.role} readOnly={write}
      onChange={event => update({ selector: { ...selector, role: event.target.value } })} /></label>
    <label>{t('desktopWorkflow.elements.name')}<Input value={selector.name}
      onChange={event => update({ selector: { ...selector, name: event.target.value } })} /></label>
    <label>{t('desktopWorkflow.elements.nativeID')}<Input value={selector.native_id ?? ''}
      onChange={event => update({ selector: { ...selector, native_id: event.target.value || undefined } })} /></label>
    {write && <label>{t('desktopWorkflow.elements.value')}<Input.TextArea rows={3} disabled={!!step.bindings?.element_value}
      value={element.value ?? ''} onChange={event => update({ value: event.target.value })} /></label>}
    {!write && <>
      <label className={styles['switch-field']}>{t('desktopWorkflow.elements.compare')}
        <Switch checked={element.expected_value !== undefined}
          onChange={checked => update({ expected_value: checked ? '' : undefined })} /></label>
      {element.expected_value !== undefined && <label>{t('desktopWorkflow.elements.expected')}
        <Input.TextArea rows={2} value={element.expected_value} onChange={event => update({ expected_value: event.target.value })} /></label>}
    </>}
  </>
}
