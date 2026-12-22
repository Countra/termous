import { Button, Input, InputNumber, Modal, Switch, Tooltip } from 'antd'
import { Play } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Definition, Parameter, PreviewStepInput, Step } from '#entities/desktop-workflow'
import { isWindowAction } from '../../model/windows'
import styles from '../shared/WorkflowForms.module.scss'

export interface PreviewStepSettings {
  schemaVersion: number
  parameters: Definition['parameters']
}

type Values = NonNullable<PreviewStepInput['values']>
const hasValue = (values: Values, id: string) => Object.prototype.hasOwnProperty.call(values, id)

export function PreviewStepButton({ step, settings, disabled, localKeyboard, execute }: {
  step: Step; settings: PreviewStepSettings; disabled: boolean; localKeyboard?: boolean
  execute: (input: PreviewStepInput) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [running, setRunning] = useState(false)
  const pending = useRef(false)
  const [prompt, setPrompt] = useState<{ input: PreviewStepInput; fields: Parameter[]; values: Values }>()
  const kind = step.kind
  const supported = kind.startsWith('pointer.') || kind.startsWith('keyboard.') || kind === 'resize' ||
    kind === 'clipboard.set_text' || kind === 'element.action' || isWindowAction(kind)
  if (!supported) return null

  const blocked = disabled || !!step.disabled || running
  const run = async (input: PreviewStepInput) => {
    if (blocked || pending.current) return
    pending.current = true
    setRunning(true)
    setPrompt(undefined)
    try { await execute(input) }
    finally { pending.current = false; setRunning(false) }
  }
  const click = () => {
    if (blocked) return
    const used = new Set(Object.values(step.bindings ?? {}))
    const parameters = settings.parameters.filter(parameter => used.has(parameter.id))
    const input = { client_request_id: crypto.randomUUID(), schema_version: settings.schemaVersion, step, parameters }
    const fields = parameters.filter(parameter => parameter.default === undefined)
    if (!fields.length) { void run(input); return }
    const values: Values = Object.fromEntries(fields.flatMap(parameter => {
      if (parameter.type === 'number') return []
      return [[parameter.id, parameter.type === 'boolean' ? false : '']]
    }))
    setPrompt({ input, fields, values })
  }
  const setValue = (id: string, value: Values[string] | null) => {
    if (!prompt) return
    const values = value === null ? { ...prompt.values } : { ...prompt.values, [id]: value }
    if (value === null) delete values[id]
    setPrompt({ ...prompt, values })
  }
  const title = t('desktopWorkflow.previewStep.execute')
  const hint = t(step.disabled ? 'desktopWorkflow.previewStep.disabled' : disabled ? 'desktopWorkflow.previewStep.waitForPreview'
    : localKeyboard && kind.startsWith('keyboard.') ? 'desktopWorkflow.previewStep.localKeyboard' : 'desktopWorkflow.previewStep.hint')
  return <>
    <Tooltip title={hint}>
      <Button data-tour="automation-trial" type="default" size="small" icon={<Play size={14} aria-hidden />} aria-label={title}
        disabled={blocked} loading={running} onClick={click}>{title}</Button>
    </Tooltip>
    {prompt && <Modal open width={420} title={title} okText={title} onCancel={() => setPrompt(undefined)}
      onOk={() => void run({ ...prompt.input, values: prompt.values })}
      okButtonProps={{ disabled: blocked || prompt.fields.some(parameter => !hasValue(prompt.values, parameter.id)) }}>
      <div className={styles['field-stack']}>
        <p className={styles.hint}>{t('desktopWorkflow.previewStep.parametersHint')}</p>
        {prompt.fields.map(parameter => <label key={parameter.id} className={styles['field-stack']}>
          <span>{parameter.name || parameter.id}</span>
          {parameter.type === 'boolean' ? <Switch checked={prompt.values[parameter.id] === true} onChange={value => setValue(parameter.id, value)} />
            : parameter.type === 'number' ? <InputNumber precision={0} min={-2147483647} max={2147483647}
              value={hasValue(prompt.values, parameter.id) ? Number(prompt.values[parameter.id]) : null} onChange={value => setValue(parameter.id, value)} />
              : parameter.sensitive ? <Input.Password autoComplete="off" value={String(prompt.values[parameter.id] ?? '')} onChange={event => setValue(parameter.id, event.target.value)} />
              : <Input value={String(prompt.values[parameter.id] ?? '')} onChange={event => setValue(parameter.id, event.target.value)} />}
        </label>)}
      </div>
    </Modal>}
  </>
}
