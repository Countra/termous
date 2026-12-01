import { Collapse, Input, InputNumber, Select, Switch } from 'antd'
import { useTranslation } from 'react-i18next'
import type { Action, OCRParameters, Parameter, Step } from '#entities/desktop-workflow'
import { OCRFields } from './OCRFields'
import { ElementStepFields } from './ElementStepFields'
import { bindElementActionArgument, elementActionBindingField, isElementStep } from '../../model/elements/steps'
import { bindOCRText, newOCRQuery } from '../../model/ocr'
import styles from '../shared/WorkflowForms.module.scss'

import { setStepTarget } from '../../model/images'
import { ImageFields, TargetFields } from './StepTargetFields'
import { stepIcons, stepLabel } from '../shared/stepPresentation'

const keyCodes = ['ControlLeft', 'ShiftLeft', 'AltLeft', 'MetaLeft', 'Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`), ...Array.from({ length: 10 }, (_, i) => `Digit${i}`), ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)]
export function StepProperties({ step, parameters, onChange, ocrDefaults }: { step: Step; parameters: Parameter[]; onChange: (step: Step) => void; ocrDefaults?: OCRParameters }) {
  const { t } = useTranslation()
  const changeAction = (patch: Partial<Action>) => onChange({ ...step, action: { ...step.action, ...patch } })
  const bindingFields = step.kind === 'keyboard.text' || step.kind === 'clipboard.set_text' ? ['text'] : step.kind === 'keyboard.key' ? ['code'] : step.kind === 'resize' ? ['width', 'height'] : step.kind === 'delay' ? ['delay_ms'] : step.kind === 'repeat' ? ['iterations'] : step.kind.startsWith('pointer.') ? [...(step.target?.kind === 'point' ? ['x', 'y'] : []), ...(step.kind === 'pointer.click' ? ['count'] : step.kind === 'pointer.scroll' ? ['delta', 'horizontal'] : step.kind === 'pointer.drag' ? ['duration_ms'] : [])] : []
  const numeric = (field: 'count' | 'delta' | 'duration_ms' | 'width' | 'height', min: number, max: number) => <label>{t(`desktopWorkflow.${field}`)}<InputNumber min={min} max={max} value={step.action[field] ?? (field === 'delta' ? 120 : field === 'count' ? 1 : 0)} onChange={(value) => changeAction({ [field]: value ?? 0 })} /></label>
  const Icon = stepIcons[step.kind]
  const elementActionBinding = elementActionBindingField(step)
  if (step.kind === 'element.set_value' && step.element) bindingFields.push('element_value')
  if (elementActionBinding) bindingFields.push(elementActionBinding)
  if (step.ocr) bindingFields.push('ocr_text')
  if (step.target?.kind === 'ocr') bindingFields.push('target_ocr_text')
  if (step.end_target?.kind === 'ocr') bindingFields.push('end_target_ocr_text')
  return <div className={styles.properties}>
    <div className={styles['kind-heading']}><Icon size={18} /><strong>{stepLabel(step.kind, t)}</strong></div>
    <label>{t('desktopWorkflow.stepName')}<Input value={step.name} maxLength={160} placeholder={t(`desktopWorkflow.kinds.${step.kind.replace(/\./g, '_')}`)} onChange={(e) => onChange({ ...step, name: e.target.value })} /></label>
    {isElementStep(step.kind) && <ElementStepFields step={step} onChange={onChange} />}
    {step.kind.startsWith('pointer.') && <><h4>{t('desktopWorkflow.target')}</h4><TargetFields value={step.target} ocrDefaults={ocrDefaults} bound={!!step.bindings?.target_ocr_text} change={(target) => onChange(setStepTarget(step, 'target', target))} /></>}
    {step.kind === 'pointer.drag' && <><h4>{t('desktopWorkflow.endTarget')}</h4><TargetFields value={step.end_target} ocrDefaults={ocrDefaults} bound={!!step.bindings?.end_target_ocr_text} change={(target) => onChange(setStepTarget(step,'end_target',target))} />{numeric('duration_ms', 0, 2000)}</>}
    {(step.kind === 'pointer.click' || step.kind === 'pointer.drag') && <label>{t('desktopWorkflow.button')}<Select value={step.action.button ?? 'left'} options={['left', 'right', 'middle'].map((value) => ({ value, label: t(`desktopWorkflow.${value}`) }))} onChange={(button) => changeAction({ button })} /></label>}
    {step.kind === 'pointer.click' && numeric('count', 1, 2)}
    {step.kind === 'pointer.scroll' && <>{numeric('delta', -1200, 1200)}<label className={styles['switch-field']}>{t('desktopWorkflow.horizontal')}<Switch checked={step.action.horizontal} onChange={(horizontal) => changeAction({ horizontal })} /></label></>}
    {step.kind === 'keyboard.key' && <label>{t('desktopWorkflow.key')}<Select showSearch value={step.action.code} options={keyCodes.map((value) => ({ value, label: value }))} onChange={(code) => changeAction({ code })} /></label>}
    {step.kind === 'keyboard.shortcut' && <label>{t('desktopWorkflow.shortcut')}<Select mode="multiple" maxCount={8} value={step.action.codes ?? []} options={keyCodes.map((value) => ({ value, label: value }))} onChange={(codes) => changeAction({ codes })} /></label>}
    {(step.kind === 'keyboard.text' || step.kind === 'clipboard.set_text') && <label>{t('desktopWorkflow.text')}<Input.TextArea disabled={!!step.bindings?.text} rows={5} maxLength={16000} value={step.action.text ?? ''} onChange={(e) => changeAction({ text: e.target.value })} /></label>}
    {step.kind === 'resize' && <>{numeric('width', 320, 8192)}{numeric('height', 200, 8192)}</>}
    {step.kind === 'delay' && <label>{t('desktopWorkflow.delay')}<InputNumber min={0} max={120000} value={step.delay_ms ?? 0} onChange={(delay_ms) => onChange({ ...step, delay_ms: delay_ms ?? 0 })} /></label>}
    {step.kind === 'repeat' && <label>{t('desktopWorkflow.iterations')}<InputNumber min={1} max={100} value={step.iterations ?? 2} onChange={(iterations) => onChange({ ...step, iterations: iterations ?? 1 })} /></label>}
    {step.kind === 'if' && <label>{t('desktopWorkflow.condition')}<Select value={step.ocr ? 'ocr' : 'image'} options={[{value:'image',label:t('desktopWorkflow.imageTarget')},{value:'ocr',label:t('desktopWorkflow.ocr.target'),disabled:!ocrDefaults}]} onChange={kind => { const bindings = {...step.bindings}; delete bindings.ocr_text; onChange({...step,bindings,ocr:kind === 'ocr' && ocrDefaults ? newOCRQuery(ocrDefaults) : undefined,image:undefined}) }} /></label>}
    {(step.kind.startsWith('image.') || step.kind === 'if' || step.kind === 'ocr.wait' || step.kind === 'ocr.assert') && <label>{t('desktopWorkflow.condition')}<Select value={step.absent ? 'absent' : 'present'} options={['present', 'absent'].map(value => ({value,label:t(`desktopWorkflow.${step.ocr ? 'ocr.' : ''}${value}`)}))} onChange={value => onChange({...step,absent:value === 'absent'})} /></label>}
    {(step.kind.startsWith('image.') || step.kind === 'if' && !step.ocr) && <ImageFields value={step.image} change={image => onChange({...step,image})} />}
    {step.ocr && <OCRFields value={step.ocr} bound={!!step.bindings?.ocr_text} change={ocr => onChange({...step,ocr})} />}
    {step.kind === 'ocr.wait' && <><label>{t('desktopWorkflow.ocr.interval')}<InputNumber min={500} max={10000} step={500} value={step.poll_interval_ms ?? 1000} onChange={v => onChange({...step,poll_interval_ms:v ?? 1000})} /></label><label>{t('desktopWorkflow.ocr.stable')}<InputNumber min={1} max={5} precision={0} value={step.stable_samples ?? 2} onChange={v => onChange({...step,stable_samples:v ?? 2})} /></label></>}
    {(step.kind === 'window.scope' || step.kind === 'image.wait' || step.kind.startsWith('pointer.') || step.ocr) && <label>{t(step.kind === 'window.scope' ? 'desktopWorkflow.windows.matchTimeout' : 'desktopWorkflow.timeout')}<InputNumber min={500} max={120000} step={500} value={step.timeout_ms || (step.ocr || step.target?.kind === 'ocr' || step.end_target?.kind === 'ocr' ? 30000 : 10000)} onChange={timeout_ms => onChange({...step,timeout_ms:timeout_ms ?? undefined})} /></label>}
    {parameters.length > 0 && bindingFields.length > 0 && <Collapse size="small" items={[{ key: 'bindings', label: t('desktopWorkflow.bindings'), children: <div className={styles.properties}>
      {bindingFields.map(field => {
        const textField = ['text', 'code', 'element_value', 'element_option'].includes(field) || field.endsWith('ocr_text')
        const type = textField ? 'string' : field === 'horizontal' ? 'boolean' : 'number'
        const label = t(`desktopWorkflow.fields.${field}`)
        return <label key={field}>{label}<Select allowClear aria-label={label} value={step.bindings?.[field]}
          options={parameters.filter(parameter => parameter.type === type).map(parameter => ({ value: parameter.id, label: parameter.name || parameter.id }))}
          onChange={(id: string | undefined) => {
            const bindings = { ...step.bindings }
            if (id) bindings[field] = id
            else delete bindings[field]
            const bound = id ? bindElementActionArgument(bindOCRText(step, field), field) : step
            onChange({ ...bound, bindings,
              action: field === 'text' && id ? { ...step.action, text: undefined } : step.action })
          }} /></label>
      })}
    </div> }]} />}
  </div>
}
