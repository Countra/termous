import { useLayoutEffect, useRef, useState } from 'react'
import { Button, Modal } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentExecutionSettings, CodingAgentModel, CodingAgentOptions } from '#common/coding-agent'
import { modalSurfaceStyles } from '#shared/ui'
import { effortName, reasoningStatus, type ReasoningDraft } from '../../model/reasoning'
import styles from './CodingAgentModelPicker.module.scss'

type Pending = {
  choice: CodingAgentOptions
  current: CodingAgentExecutionSettings
  readLegacy: () => Promise<CodingAgentExecutionSettings>
  checking?: boolean
  reject: (error: unknown) => void
  resolve: (result?: { settings: CodingAgentExecutionSettings; options: CodingAgentOptions }) => void
}

function inheritReasoning(choice: CodingAgentOptions) {
  const options = { ...choice }
  delete options.model
  delete options.effort
  return options
}

export function useReasoningConfirmation(settings: CodingAgentExecutionSettings, models: CodingAgentModel[], allowed: boolean) {
  const { t } = useTranslation()
  const [pending, setPending] = useState<Pending>()
  const active = useRef<Pending | undefined>(undefined)
  const commandConflict = useRef(false)
  const live = useRef({ settings, models, allowed })
  useLayoutEffect(() => {
    live.current = { settings, models, allowed }
    if (!allowed && active.current) {
      active.current.resolve()
      active.current = undefined
      setPending(undefined)
    }
  }, [allowed, settings, models])
  useLayoutEffect(() => () => {
    live.current.allowed = false
    active.current?.resolve()
    active.current = undefined
  }, [])

  async function confirm(options: CodingAgentOptions, draft: ReasoningDraft | undefined, readLegacy: () => Promise<CodingAgentExecutionSettings>) {
    if (!options.model && !options.effort) return { settings, options }
    // 旧主机没有提交时复核，仅对显式覆盖在发送前补读一次。
    const current = settings.settings_digest ? settings : await readLegacy()
    if (!live.current.allowed || active.current) return
    const choice = { ...options, model: options.model ?? settings.model }
    const { conflict, valid, same } = reasoningStatus(live.current.models, current, choice, draft ?? { base: settings })
    // 带任务的快捷命令没有预先保存的选择。主机已拒绝旧摘要时，不能用刷新后的摘要静默重试。
    if (same || !conflict && (draft || !commandConflict.current)) {
      commandConflict.current = false
      return { settings: current, options: same && !valid ? inheritReasoning(options) : options }
    }
    return new Promise<{ settings: CodingAgentExecutionSettings; options: CodingAgentOptions } | undefined>((resolve, reject) => {
      active.current = { choice, current, readLegacy, resolve, reject }
      setPending(active.current)
    })
  }

  async function finish(use?: 'current' | 'mine') {
    let item = active.current
    if (!item || !pending || item !== pending) return
    if (use && !visible.settings_digest) {
      if (item.checking) return
      item = { ...item, checking: true }
      active.current = item
      setPending(item)
      try {
        const fresh = await item.readLegacy()
        if (active.current !== item) return
        if (fresh.model !== visible.model || fresh.effort !== visible.effort || fresh.settings_digest) {
          active.current = { ...item, checking: false, current: fresh }
          setPending(active.current)
          return
        }
      } catch (error) {
        if (active.current === item) {
          active.current = undefined
          setPending(undefined)
          item.reject(error)
        }
        return
      }
    }
    active.current = undefined
    setPending(undefined)
    if (!use || !live.current.allowed) { item.resolve(); return }
    commandConflict.current = false
    const options = use === 'current' ? inheritReasoning(item.choice) : item.choice
    item.resolve({ settings: visible, options })
  }

  const visible = settings.settings_digest ? settings : pending?.current ?? settings
  const label = (choice: CodingAgentOptions) => [
    models.find(m => m.id === choice.model)?.name || choice.model || t('codingAgent.inherit'),
    choice.effort && effortName(t, choice.effort),
  ].filter(Boolean).join(' · ')
  const valid = pending && reasoningStatus(models, visible, pending.choice).valid
  const dialog = pending && <Modal open centered width={440} rootClassName={modalSurfaceStyles.root}
    title={t('codingAgent.reasoningConflict')} onCancel={() => finish()} footer={[
      <Button key="cancel" onClick={() => finish()}>{t('codingAgent.cancel')}</Button>,
      <Button key="current" disabled={pending.checking} onClick={() => finish('current')}>{t('codingAgent.reasoningUseCurrent')}</Button>,
      <Button key="mine" type="primary" disabled={!valid || pending.checking} onClick={() => finish('mine')}>{t('codingAgent.reasoningUseMine')}</Button>,
    ]}>
    <dl className={styles.comparison} aria-live="polite">
      <dt>{t('codingAgent.reasoningCurrent')}</dt><dd>{label(visible)}</dd>
      <dt>{t('codingAgent.reasoningMine')}</dt><dd>{label(pending.choice)}</dd>
    </dl>
    {!valid && <p>{t('codingAgent.reasoningUnavailable')}</p>}
  </Modal>
  return { confirm, dialog, markCommandConflict: () => { commandConflict.current = true } }
}
