import type { ReactNode } from 'react'
import { Alert, App, Button, Modal } from 'antd'
import { Copy, MessageSquare, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSession } from '#common/coding-agent'
import type { CodingAgentOrganization } from '#common/coding-workspace'
import { writeClipboardText } from '#shared/clipboard'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './CodingAgentSessionDialogs.module.scss'

export function CodingAgentSessionPropertiesDialog({ session, connection, loading, error, refresh, close, organization, projectName }: {
  session: CodingAgentSession; connection: CodingAgentConnection; loading: boolean; error: string; refresh: () => void; close: () => void
  organization?: CodingAgentOrganization; projectName?: string
}) {
  const { t, i18n } = useTranslation(), { message } = App.useApp()
  const settings = session.execution_settings, access = settings?.access, usage = session.usage
  const unknown = t('codingAgent.unknown')
  const native = (value: string | undefined, prefix = '') => value ? t(`codingAgent.${prefix}${value}`, { defaultValue: value }) : unknown
  const yesNo = (value: boolean | undefined) => value === undefined ? unknown : t(value ? 'codingAgent.yes' : 'codingAgent.no')
  const count = (value: number | null | undefined) => value == null ? unknown : value.toLocaleString(i18n?.language)
  function date(value: number) {
    const time = new Date(value * 1000)
    return value > 0 && Number.isFinite(time.getTime()) ? time.toLocaleString(i18n?.language, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : unknown
  }
  async function copy(value: string) {
    try { await writeClipboardText(value); void message.success(t('codingAgent.copied')) }
    catch (e) { void message.error(e instanceof Error ? e.message : String(e)) }
  }
  function field(key: string, value: ReactNode, copyValue?: string) {
    return <div className={styles.property} key={key}><dt>{t(`codingAgent.${key}`)}</dt>
      <dd><span className={copyValue ? styles.identifier : undefined}>{value || unknown}</span>{copyValue && <Button type="text" size="small"
        aria-label={t('codingAgent.copyProperty', { name: t(`codingAgent.${key}`) })} icon={<Copy size={13} aria-hidden="true" />} onClick={() => void copy(copyValue)} />}</dd></div>
  }
  return <Modal open centered title={t('codingAgent.properties')} width={660} rootClassName={modalSurfaceStyles.root}
    classNames={{ body: styles['properties-body'] }} onCancel={close} footer={<>
      <Button icon={<RefreshCw size={14} aria-hidden="true" />} loading={loading && { delay: 200 }} disabled={loading || connection.state !== 'connected'} onClick={refresh}>{t('codingAgent.refresh')}</Button>
      <Button type="primary" onClick={close}>{t('codingAgent.close')}</Button>
    </>}>
    <div className={styles.identity}><span className={styles['session-icon']}><MessageSquare size={19} aria-hidden="true" /></span>
      <div><strong>{session.title || t('codingAgent.untitled')}</strong><span>{native(session.status)}</span></div>
      {loading && <span className={styles['read-status']} role="status">{t('codingAgent.loading')}</span>}
    </div>
    {error && <Alert type="error" showIcon title={error} action={<Button size="small" disabled={loading || connection.state !== 'connected'} onClick={refresh}>{t('codingAgent.retry')}</Button>} />}
    <section className={styles.section}><h3>{t('codingAgent.basicProperties')}</h3><dl>
      {field('sessionId', session.id, session.id)}
      {session.tree_id && field('sessionTreeId', session.tree_id, session.tree_id)}
      {field('directory', session.directory, session.directory || undefined)}
      {field('createdAt', date(session.created_at))}
      {field('updatedAt', date(session.updated_at))}
      {field('project', projectName || t('codingAgent.otherSessions'))}
      {field('pinned', yesNo(!!organization?.pinned_at))}
      {field('creationOrigin', organization?.origin === 'termous' ? 'Termous' : unknown)}
    </dl></section>
    <section className={styles.section}><h3>{t('codingAgent.executionState')}</h3><dl>
      {field('connectionState', native(connection.state))}
      {field('sessionLoaded', yesNo(session.loaded))}
      {field('inputAllowed', yesNo(session.input_allowed))}
      {field('contextCompacting', yesNo(session.compacting))}
      {session.turn_id && field('turnId', session.turn_id, session.turn_id)}
    </dl></section>
    <section className={styles.section}><h3>{t('codingAgent.sessionParameters')}</h3><dl>
      {field('model', settings?.model || session.model)}
      {field('effort', settings?.effort === '' ? t('codingAgent.nativeNoEffort') : native(settings?.effort, 'effort_'))}
      {field('mode', settings?.mode === 'default' ? t('codingAgent.modeDefault') : native(settings?.mode))}
      {access?.profile && field('permissionProfile', access.profile)}
      {field('sandbox', native(access?.sandbox || settings?.sandbox, 'sandbox_'))}
      {field('approval', native(access?.approval || settings?.approval, 'policy_'))}
      {field('reviewer', native(access?.reviewer, 'reviewer_'))}
    </dl></section>
    <section className={styles.section}><h3>{t('codingAgent.usage')}</h3><dl>
      {field('input', count(usage?.input_tokens))}
      {field('output', count(usage?.output_tokens))}
      {field('cachedInput', count(usage?.cached_input_tokens))}
      {field('total', count(usage?.total_tokens))}
      {field('contextWindow', count(usage?.context_window))}
    </dl></section>
    {session.goal?.value && <section className={styles.section}><h3>Goal</h3><dl>
      {field('goalObjective', session.goal.value.objective)}
      {field('goalState', native(session.goal.value.status, 'goalStatus_'))}
      {field('sessionGoalBudget', count(session.goal.value.token_budget))}
    </dl></section>}
    {session.failure && <Alert type="error" showIcon title={session.failure.message} description={[session.failure.code, session.failure.http_status && `HTTP ${session.failure.http_status}`].filter(Boolean).join(' · ') || undefined} />}
    <section className={styles.section}><h3>{t('codingAgent.dataSource')}</h3><dl>
      {field('sourceId', connection.source_id, connection.source_id || undefined)}
      {field('connectionGeneration', connection.generation, connection.generation || undefined)}
      {connection.version && field('nativeVersion', connection.version)}
    </dl></section>
  </Modal>
}
