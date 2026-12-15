import { Alert, App, Button } from 'antd'
import { Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSession } from '#common/coding-agent'
import type { CodingAgentOrganization } from '#common/coding-workspace'
import { writeClipboardText } from '#shared/clipboard'
import { formatCodingAgentTokens } from '../../../model/contextUsage'
import { effortName } from '../../../model/reasoning'
import styles from './CodingAgentSessionOverview.module.scss'

export interface CodingAgentSessionOverviewProps {
  session: CodingAgentSession; connection: CodingAgentConnection; loading: boolean; error: string; refresh: () => void
  organization?: CodingAgentOrganization; projectName?: string
}

export function CodingAgentSessionOverview({ session, connection, loading, error, refresh, organization, projectName }: CodingAgentSessionOverviewProps) {
  const { t, i18n } = useTranslation(), { message } = App.useApp()
  const settings = session.execution_settings, access = settings?.access, usage = session.usage
  const unknown = t('codingAgent.unknown')
  const native = (value: string | undefined, prefix = '') => value ? t(`codingAgent.${prefix}${value}`, { defaultValue: value }) : unknown
  const yesNo = (value: boolean | undefined) => value === undefined ? unknown : t(value ? 'codingAgent.yes' : 'codingAgent.no')
  function date(value: number) {
    const time = new Date(value * 1000)
    return value > 0 && Number.isFinite(time.getTime()) ? time.toLocaleString(i18n?.language, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : unknown
  }
  async function copy(value: string) {
    try { await writeClipboardText(value); void message.success(t('codingAgent.copied')) }
    catch (e) { void message.error(e instanceof Error ? e.message : String(e)) }
  }
  function field(key: string, value: string | undefined, { copyValue, wide, title }: { copyValue?: string; wide?: boolean; title?: string } = {}) {
    const label = t(`codingAgent.${key}`)
    return <div className={styles.property} data-wide={wide || undefined}>
      <dt>{label}</dt>
      <dd data-missing={!value || undefined}>
        <span className={copyValue ? styles.identifier : undefined} title={title}>{value || unknown}</span>
        {copyValue && <Button className={styles.copy} type="text" size="small"
          aria-label={t('codingAgent.copyProperty', { name: label })} icon={<Copy size={13} aria-hidden="true" />} onClick={() => void copy(copyValue)} />}
      </dd>
    </div>
  }
  function tokenField(key: string, value: number | null | undefined) {
    if (value == null) return field(key, undefined)
    return field(key, formatCodingAgentTokens(value), { title: value >= 1_000 ? value.toLocaleString(i18n?.language) : undefined })
  }
  return <div className={styles.overview} aria-busy={loading || undefined}>
    {error && <Alert className={styles.wide} type="error" showIcon title={error} action={<Button size="small" disabled={loading || connection.state !== 'connected'} onClick={refresh}>{t('codingAgent.retry')}</Button>} />}
    {session.failure && <Alert className={styles.wide} type="error" showIcon title={session.failure.message} description={[session.failure.code, session.failure.http_status && `HTTP ${session.failure.http_status}`].filter(Boolean).join(' · ') || undefined} />}
    <section className={styles.wide}>
      <h3>{t('codingAgent.basicProperties')}</h3>
      <div className={styles.surface}>
        <dl className={styles.metadata}>
          {field('sessionId', session.id, { copyValue: session.id, wide: !session.tree_id })}
          {session.tree_id && field('sessionTreeId', session.tree_id, { copyValue: session.tree_id })}
          {field('directory', session.directory, { copyValue: session.directory, wide: true })}
        </dl>
        <dl className={styles.facts}>
          {field('project', projectName || t('codingAgent.otherSessions'))}
          {field('createdAt', date(session.created_at))}
          {field('updatedAt', date(session.updated_at))}
          {field('pinned', yesNo(!!organization?.pinned_at))}
          {field('creationOrigin', organization?.origin === 'termous' ? 'Termous' : unknown)}
        </dl>
      </div>
    </section>
    <section className={styles.wide}>
      <h3>{t('codingAgent.usage')}</h3>
      <dl className={`${styles.surface} ${styles.metrics}`}>
        {tokenField('total', usage?.total_tokens)}
        {tokenField('input', usage?.input_tokens)}
        {tokenField('output', usage?.output_tokens)}
        {tokenField('cachedInput', usage?.cached_input_tokens)}
        {tokenField('contextWindow', usage?.context_window)}
      </dl>
    </section>
    <section><h3>{t('codingAgent.executionState')}</h3><dl className={`${styles.surface} ${styles.rows}`}>
      {field('connectionState', native(connection.state))}
      {field('sessionLoaded', yesNo(session.loaded))}
      {field('inputAllowed', yesNo(session.input_allowed))}
      {field('contextCompacting', yesNo(session.compacting))}
      {session.turn_id && field('turnId', session.turn_id, { copyValue: session.turn_id })}
    </dl></section>
    <section><h3>{t('codingAgent.sessionParameters')}</h3><dl className={`${styles.surface} ${styles.rows}`}>
      {field('model', settings?.model || session.model)}
      {field('effort', settings?.effort == null ? unknown : settings.effort === '' ? t('codingAgent.nativeNoEffort') : effortName(t, settings.effort))}
      {field('mode', settings?.mode === 'default' ? t('codingAgent.modeDefault') : native(settings?.mode))}
      {access?.profile && field('permissionProfile', access.profile)}
      {field('sandbox', native(access?.sandbox || settings?.sandbox, 'sandbox_'))}
      {field('approval', native(access?.approval || settings?.approval, 'policy_'))}
      {field('reviewer', native(access?.reviewer, 'reviewer_'))}
    </dl></section>
    {session.goal?.value && <section className={styles.wide}><h3>Goal</h3><dl className={`${styles.surface} ${styles.metadata}`}>
      {field('goalObjective', session.goal.value.objective, { wide: true })}
      {field('goalState', native(session.goal.value.status, 'goalStatus_'))}
      {tokenField('sessionGoalBudget', session.goal.value.token_budget)}
    </dl></section>}
    <section className={styles.wide}><h3>{t('codingAgent.dataSource')}</h3><dl className={`${styles.surface} ${styles.metadata}`}>
      {field('sourceId', connection.source_id, { copyValue: connection.source_id })}
      {field('connectionGeneration', connection.generation, { copyValue: connection.generation })}
      {connection.version && field('nativeVersion', connection.version)}
    </dl></section>
  </div>
}
