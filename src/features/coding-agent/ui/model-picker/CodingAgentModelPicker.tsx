import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from 'antd'
import type { GetRef } from 'antd'
import { ArrowLeft, Check, ChevronRight, Infinity as InfinityIcon, RotateCcw } from 'lucide-react'
import { DisclosureIcon } from '#shared/ui'
import { useTranslation } from 'react-i18next'
import type { CodingAgentModel, CodingAgentOptions } from '#common/coding-agent'
import { CodingAgentPopover } from '../primitives/CodingAgentPopover'
import { CodingAgentToolbarTooltip } from '../primitives/CodingAgentToolbarTooltip'
import { CodingAgentModelView } from './CodingAgentModelView'
import { effortName, reasoningLevels } from '../../model/reasoning'
import styles from './CodingAgentModelPicker.module.scss'

function revealModel(target: HTMLElement) {
  const list = target.closest<HTMLElement>('[data-model-list]')
  if (list && (target.offsetTop < list.scrollTop || target.offsetTop + target.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = Math.max(0, target.offsetTop - (list.clientHeight - target.offsetHeight) / 2)
}

export function CodingAgentModelPicker({ models, value, previousEffort, disabled, open, onOpenChange, apply }: {
  models: CodingAgentModel[]; value: CodingAgentOptions; disabled: boolean; open: boolean
  previousEffort?: string
  onOpenChange: (value: boolean) => void; apply: (options: CodingAgentOptions) => Promise<void>
}) {
  const { t } = useTranslation(), id = useId()
  const [view, setView] = useState<'effort' | 'models'>('effort'), [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<number>(), dragging = useRef(false)
  const trigger = useRef<GetRef<typeof Button>>(null), panel = useRef<HTMLDivElement>(null)
  const pending = useRef<{ returnToEffort: boolean } | null>(null)
  const pendingFocus = useRef(false)
  const current = models.find(model => model.id === value.model)
  const { levels: efforts, fallback, persistent } = reasoningLevels(current)
  const active = persistent && value.effort === 'persistent'
  const restore = previousEffort && efforts.includes(previousEffort) ? previousEffort : fallback
  // 持续执行的满轨只表示模式，滑块的实际位置仍然对应退出后恢复的普通档位。
  const locked = active && !!restore
  const index = efforts.indexOf(locked ? restore : value.effort ?? '')
  const modelName = current?.name || value.model || t('codingAgent.selectModel')
  const selectedIndex = preview ?? Math.max(0, index)
  const label = effortName(t, preview === undefined ? value.effort : efforts[preview])
  const recoveryHint = t(efforts.length ? 'codingAgent.selectEffort' : 'codingAgent.selectModel')
  const persistentHint = locked ? t('codingAgent.exitPersistent', { effort: effortName(t, restore) })
    : active ? recoveryHint : t('codingAgent.persistentHint')
  useLayoutEffect(() => {
    dragging.current = false
    setPreview(undefined)
  }, [open, current, value.effort])
  function focusPanel() {
    const node = panel.current
    if (!node) return
    // 入场动画或模型保存完成时，保留用户已移到其他控件的焦点。
    const { activeElement, body } = node.ownerDocument
    if (activeElement !== trigger.current && activeElement !== body) return
    const target = node.querySelector<HTMLElement>('[aria-current="true"]:not(:disabled)') ?? node.querySelector<HTMLElement>('input:not(:disabled)') ?? node.querySelector<HTMLElement>('button:not(:disabled)')
    target?.focus({ preventScroll: true })
    if (target) revealModel(target)
  }
  useLayoutEffect(() => {
    // 离开模型列表后，保存仍会完成，但不再切换用户当前的页面。
    if (pending.current && (!open || view !== 'models')) pending.current.returnToEffort = false
    if (pendingFocus.current && open) focusPanel()
    pendingFocus.current = false
  }, [open, view])
  function changeView(next: 'effort' | 'models') { pendingFocus.current = true; setView(next) }
  async function change(options: CodingAgentOptions) {
    if (pending.current || disabled) return
    if (options.model ? options.model === value.model : options.effort === value.effort) {
      setPreview(undefined)
      if (options.model) changeView('effort')
      return
    }
    const request = { returnToEffort: !!options.model }
    pending.current = request
    setSaving(true)
    if (!locked && options.effort && efforts.includes(options.effort)) setPreview(efforts.indexOf(options.effort))
    try {
      await apply(options)
      if (request.returnToEffort) changeView('effort')
    } catch { /* 原生错误由调用方展示，保留弹层和已确认的值供修正。 */ }
    finally { pending.current = null; setSaving(false); setPreview(undefined) }
  }
  return <CodingAgentPopover trigger="click" placement="topRight" open={open} onOpenChange={visible => { if (visible) setView('effort'); onOpenChange(visible) }} afterOpenChange={visible => { if (visible && open) focusPanel() }} content={
    <div ref={panel} className={styles.panel} role="dialog" aria-label={t('codingAgent.model')} aria-busy={saving} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); onOpenChange(false); trigger.current?.focus() }
    }}>
      <CodingAgentModelView view={view} open={open}>{view === 'effort' ? <div className={styles['effort-view']} data-persistent={locked}>
        <div className={styles['effort-heading']}>
          <button type="button" className={styles.selection} onClick={() => changeView('models')} aria-label={t('codingAgent.selectModel')}><strong title={label}>{label}</strong><span className={styles['selection-model']}><span>{modelName}</span><ChevronRight size={12} /></span></button>
          <button type="button" className={styles.reset} disabled={disabled || saving || !fallback || value.effort === fallback} aria-label={t('codingAgent.resetEffort')} onClick={() => void change({ effort: fallback })}><RotateCcw size={14} /></button>
        </div>
        <div className={styles.levels}>
        {efforts.length > 1 || locked ? <div className={styles.slider} data-dragging={preview !== undefined} data-unknown={index < 0 && preview === undefined} style={{ '--effort-position': efforts.length === 1 ? 0.5 : selectedIndex / (efforts.length - 1) } as CSSProperties}>
          <div className={styles.track} aria-hidden="true"><span className={styles.fill} /></div>
          <div className={styles.dots} aria-hidden="true">{efforts.map(effort => <i key={effort} />)}</div>
          <span className={styles.thumb} aria-hidden="true" />
          {efforts.length > 1 && <input id={id} type="range" min={0} max={efforts.length - 1} step={1} value={selectedIndex} disabled={disabled || saving || locked} aria-label={t('codingAgent.effort')} aria-valuetext={label}
            onPointerDown={event => { dragging.current = true; event.currentTarget.setPointerCapture?.(event.pointerId) }}
            onPointerUp={event => { if (dragging.current) { dragging.current = false; void change({ effort: efforts[Number(event.currentTarget.value)] }) } }}
            onPointerCancel={() => { dragging.current = false; setPreview(undefined) }}
            onBlur={() => { dragging.current = false; if (!pending.current) setPreview(undefined) }}
            onChange={event => { const next = Number(event.target.value); if (dragging.current) setPreview(next); else void change({ effort: efforts[next] }) }} />}
        </div> : <div className={styles['single-effort']}>{efforts.length === 1
          ? <button type="button" disabled={disabled || saving || efforts[0] === value.effort} onClick={() => void change({ effort: efforts[0] })}>{effortName(t, efforts[0])}</button>
          : t('codingAgent.noCatalog')}</div>}
        {persistent && <CodingAgentToolbarTooltip title={persistentHint} disabled={disabled || saving}>
          <button type="button" className={styles.persistent} aria-label="Persistent" aria-pressed={active} aria-description={persistentHint}
            disabled={disabled || saving || active && !restore} onClick={() => void change({ effort: active ? restore : 'persistent' })}>
            <InfinityIcon size={19} aria-hidden="true" />
          </button>
        </CodingAgentToolbarTooltip>}
        </div>
        {active && !restore && <small role="status">{recoveryHint}</small>}
      </div> : <>
        <div className={styles['list-heading']}><button type="button" aria-label={t('codingAgent.backToEffort')} onClick={() => changeView('effort')}><ArrowLeft size={15} /></button><span>{t('codingAgent.selectModel')}</span></div>
        <div className={styles.models} data-model-list role="group" aria-label={t('codingAgent.selectModel')} onWheel={event => event.stopPropagation()} onKeyDown={event => {
          if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
          const at = buttons.indexOf(event.target as HTMLButtonElement)
          if (at < 0) return
          event.preventDefault()
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
          const target = buttons[next]
          target?.focus({ preventScroll: true }); if (target) revealModel(target)
        }}>
          {models.map(model => <button key={model.id} type="button" aria-current={model.id === value.model ? 'true' : undefined} aria-pressed={model.id === value.model} disabled={disabled || saving} onClick={() => void change({ model: model.id, effort: reasoningLevels(model).fallback })}><span>{model.name || model.id}</span>{model.id === value.model && <Check size={15} />}</button>)}
          {!models.length && <small>{t('codingAgent.noCatalog')}</small>}
        </div>
      </>}</CodingAgentModelView>
    </div>
  }>
    <Button ref={trigger} type="text" disabled={disabled} className={styles.trigger} loading={saving ? { delay: 200 } : false} aria-label={t('codingAgent.model')} aria-expanded={open} aria-haspopup="dialog"><span>{current?.name || value.model || t('codingAgent.inherit')}{value.effort ? ` · ${effortName(t, value.effort)}` : ''}</span><DisclosureIcon direction="down" expanded={open} /></Button>
  </CodingAgentPopover>
}
