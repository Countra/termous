import { useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import { getTermousBridge } from '#shared/bridge'
import type { CodingAgentInteraction as Interaction } from '#common/coding-agent'
import styles from './CodingAgent.module.scss'

export function CodingAgentInteraction({ value, answer, onError, disabled }: { value: Interaction; disabled?: boolean; answer: (decision: string, fields: Record<string, string[]>) => Promise<void>; onError: (error: string) => void }) {
  const { t } = useTranslation(), [fields, setFields] = useState<Record<string, string[]>>(() => Object.fromEntries(value.questions.filter((q) => q.required && q.kind === 'array').map((q) => [q.id, []]))), [busy, setBusy] = useState(false)
  const locked = disabled || busy || value.state === 'submitted'
  async function submit(decision: string) { if (locked) return; setBusy(true); try { await answer(decision, fields) } catch (e) { onError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) } }
  return <section className={styles.interaction} aria-label={t('codingAgent.waiting')}>
    <strong>{t('codingAgent.waiting')}</strong><pre>{value.title}</pre>
    {!value.supported && <Alert type="warning" title={t('codingAgent.unsupported')} />}
    {value.questions.map((q) => <label key={q.id}>{q.title}{q.required && ' *'}<small>{q.description}</small>
      {q.kind === 'array' ? <SelectControl disabled={locked} mode="multiple" value={fields[q.id] ?? []} options={q.choices?.map((c) => ({ value: c.value ?? c.label, label: c.label })) ?? []} onChange={(values) => setFields((f) => ({ ...f, [q.id]: values }))} /> : q.kind === 'boolean' ? <SelectControl disabled={locked} value={fields[q.id]?.[0]} options={[{ value: 'true', label: t('codingAgent.yes') }, { value: 'false', label: t('codingAgent.no') }]} onChange={(v) => setFields((f) => ({ ...f, [q.id]: [v] }))} /> : <Input disabled={locked} type={q.is_secret ? 'password' : 'text'} value={fields[q.id]?.[0] ?? ''} onChange={(e) => setFields((f) => ({ ...f, [q.id]: [e.target.value] }))} />}
      {q.kind !== 'array' && q.choices?.map((choice) => <Button key={choice.label} disabled={locked} size="small" title={choice.description} onClick={() => setFields((f) => ({ ...f, [q.id]: [choice.value ?? choice.label] }))}>{choice.label}</Button>)}
    </label>)}
    {value.url && <Button onClick={() => { void getTermousBridge()?.external?.openUrl(value.url!).catch((e: Error) => onError(e.message)) }}>{t('codingAgent.openLink')}</Button>}
    <div className={styles.actions}>{value.state === 'submitted' ? <span>{t('codingAgent.submitted')}</span> : value.decisions.map((decision) => <Button key={decision} disabled={disabled} loading={busy} type={decision === 'submit' ? 'primary' : 'default'} onClick={() => void submit(decision)}>{decision === 'submit' ? t('codingAgent.answer') : t(`codingAgent.${decision}`, { defaultValue: decision })}</Button>)}</div>
  </section>
}
