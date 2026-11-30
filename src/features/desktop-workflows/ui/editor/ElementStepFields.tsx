import { Button, Input, InputNumber, Select, Switch } from 'antd'
import { ScanLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { elementActionKinds, elementScrollDirections, type ElementAction } from '#common/contracts'
import type { ElementStep, Step } from '#entities/desktop-workflow'
import { changeElementActionKind, elementStepRequiresText } from '../../model/elements/steps'
import styles from '../shared/WorkflowForms.module.scss'

export function ElementStepFields({ step, onChange, onPick }: {
  step: Step; onChange: (step: Step) => void; onPick?: () => void
}) {
  const { t } = useTranslation()
  const textOnly = elementStepRequiresText(step)
  const element = step.element ?? { selector: { role: '', name: '' } }
  const selector = textOnly ? { ...element.selector, role: 'textfield' } : element.selector
  const action = step.kind === 'element.action' ? element.action : undefined
  const update = (patch: Partial<ElementStep>) => onChange({ ...step, element: { ...element, selector, ...patch } })
  const updateAction = (patch: Partial<ElementAction>) => {
    if (action) update({ action: { ...action, ...patch } })
  }
  return <>
    {step.kind === 'element.action' && <label>{t('desktopWorkflow.elements.action')}
      <Select aria-label={t('desktopWorkflow.elements.action')} value={action?.kind}
        options={elementActionKinds.map(value => ({ value, label: t(`desktopWorkflow.elements.actions.${value}`) }))}
        onChange={kind => onChange(changeElementActionKind(step, kind))} />
    </label>}
    {onPick && <Button icon={<ScanLine size={15} />} onClick={onPick}>{t('desktopWorkflow.elements.pick')}</Button>}
    <label>{t('desktopWorkflow.elements.role')}<Input value={selector.role} readOnly={textOnly}
      onChange={event => update({ selector: { ...selector, role: event.target.value } })} /></label>
    <label>{t('desktopWorkflow.elements.name')}<Input value={selector.name}
      onChange={event => update({ selector: { ...selector, name: event.target.value } })} /></label>
    <label>{t('desktopWorkflow.elements.nativeID')}<Input value={selector.native_id ?? ''}
      onChange={event => update({ selector: { ...selector, native_id: event.target.value || undefined } })} /></label>
    {step.kind === 'element.set_value' && <label>{t('desktopWorkflow.elements.value')}<Input.TextArea rows={3} disabled={!!step.bindings?.element_value}
      value={element.value ?? ''} onChange={event => update({ value: event.target.value })} /></label>}
    {action?.kind === 'set_value' && <label>{t('desktopWorkflow.elements.value')}
      <Input.TextArea rows={3} disabled={!!step.bindings?.element_value} value={action.value ?? ''}
        onChange={event => updateAction({ value: event.target.value })} /></label>}
    {action?.kind === 'select' && <label>{t('desktopWorkflow.elements.option')}
      <Input disabled={!!step.bindings?.element_option} value={action.option ?? ''}
        onChange={event => updateAction({ option: event.target.value || undefined })} /></label>}
    {action?.kind === 'scroll' && <div className={styles['field-pair']}>
      <label>{t('desktopWorkflow.scrollDirection')}
        <Select aria-label={t('desktopWorkflow.scrollDirection')} value={action.direction}
          options={elementScrollDirections.map(value => ({ value, label: t(`desktopWorkflow.elements.directions.${value}`) }))}
          onChange={direction => updateAction({ direction })} /></label>
      <label>{t('desktopWorkflow.elements.scrollAmount')}
        <InputNumber min={1} max={1000} precision={0} value={action.amount ?? 1}
          onChange={amount => updateAction({ amount: amount ?? undefined })} /></label>
    </div>}
    {step.kind === 'element.read' && <>
      <label className={styles['switch-field']}>{t('desktopWorkflow.elements.compare')}
        <Switch checked={element.expected_value !== undefined}
          onChange={checked => update({ expected_value: checked ? '' : undefined })} /></label>
      {element.expected_value !== undefined && <label>{t('desktopWorkflow.elements.expected')}
        <Input.TextArea rows={2} value={element.expected_value} onChange={event => update({ expected_value: event.target.value })} /></label>}
    </>}
  </>
}
