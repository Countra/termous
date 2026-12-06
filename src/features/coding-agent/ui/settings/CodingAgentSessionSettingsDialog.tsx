import { useId, useRef, useState, useSyncExternalStore } from 'react'
import { Alert, Button, Modal, Popconfirm } from 'antd'
import { Gauge, Settings2, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentOptions, CodingAgentSession, CodingAgentSettingsContext, CodingAgentUsage } from '#common/coding-agent'
import { FeedbackMessage, modalSurfaceStyles } from '#shared/ui'
import { selectsFullAccess } from '../../model/permissionPresets'
import { codingAgentFeedback, type CodingAgentFeedback } from '../../model/feedback'
import { CodingAgentPendingOperation } from '../../model/operation'
import { CodingAgentFeedbackNotice } from '../primitives/CodingAgentFeedbackNotice'
import { codingAgentEnginePresentation } from '../engines/enginePresentation'
import { CodingAgentSessionContext } from './CodingAgentSessionContext'
import { CodingAgentSessionPermissions, CodingAgentSessionSummary } from './CodingAgentSessionSettings'
import { CodingAgentSettingsNavigation } from './CodingAgentSettingsNavigation'
import styles from './CodingAgentSessionSettingsDialog.module.scss'

const tabs = ['parameters', 'permissions', 'context'] as const
const definitions = {
  parameters: { label: 'sessionParameters', icon: SlidersHorizontal },
  permissions: { label: 'sessionPermissions', icon: ShieldCheck },
  context: { label: 'contextSettings', icon: Gauge },
}
type SessionTab = typeof tabs[number]

const narrowQuery = '(width <= 640px)'
function subscribeToLayout(notify: () => void) {
  const media = window.matchMedia(narrowQuery)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}
const isNarrow = () => window.matchMedia(narrowQuery).matches

export function CodingAgentSessionSettingsDialog({ engine, session, usage, context, contextError, contextLoading, retry, busy, fullAccessEnabled, apply, close, openGlobalSettings }: {
  engine: string
  session: CodingAgentSession
  usage?: CodingAgentUsage
  context?: CodingAgentSettingsContext
  contextError?: string
  contextLoading: boolean
  retry: () => void
  busy: boolean
  fullAccessEnabled: boolean
  apply: (options: CodingAgentOptions) => Promise<void>
  close: () => void
  openGlobalSettings?: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const narrow = useSyncExternalStore(subscribeToLayout, isNarrow, () => false)
  const { name, Icon } = codingAgentEnginePresentation(engine)
  const scroll = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<SessionTab>('parameters')
  const [options, setOptions] = useState<CodingAgentOptions>({})
  const [error, setError] = useState<CodingAgentFeedback>()
  const [saving, setSaving] = useState(false)
  const [destination, setDestination] = useState<'session' | 'global'>()
  const submitting = useRef(false)
  const changed = Object.values(options).some(value => value !== undefined)
  const canApply = session.loaded && session.input_allowed !== false && !session.compacting
  const blocked = !fullAccessEnabled && selectsFullAccess(options)
  const editingDisabled = busy || saving || !!destination
  const canSave = !editingDisabled && canApply && changed && !blocked

  function selectTab(next: SessionTab) {
    if (next === tab) return
    setTab(next)
    if (scroll.current) scroll.current.scrollTop = 0
  }

  function dismiss(next: 'session' | 'global') {
    if (!submitting.current) setDestination(next)
  }

  function changeOptions(value: CodingAgentOptions) {
    setOptions(value)
    setError(undefined)
  }

  async function submit() {
    if (!canSave || submitting.current) return
    submitting.current = true
    setSaving(true)
    setError(undefined)
    try {
      await apply(options)
      setDestination('session')
    } catch (cause) {
      if (cause instanceof CodingAgentPendingOperation) setDestination('session')
      else setError(codingAgentFeedback(cause, 'settings'))
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  return <Modal open={!destination} centered width={900} title={t('codingAgent.sessionSettings')} footer={null}
    rootClassName={modalSurfaceStyles.root} className={styles.dialog}
    classNames={{ container: styles.container, header: styles.header, body: styles.body }}
    closable={!saving} keyboard={!saving} mask={{ closable: false }} onCancel={() => dismiss('session')}
    focusable={{ focusTriggerAfterClose: destination !== 'global' }}
    afterClose={() => {
      close()
      if (destination === 'global') openGlobalSettings?.()
    }}>
    {!destination && tab !== 'parameters' && contextError && <FeedbackMessage type="warning"
      title={t('codingAgent.diagnostic.operations.settings_read')} description={contextError}
      action={<Button size="small" disabled={contextLoading} onClick={retry}>{t('codingAgent.diagnostic.retryRead')}</Button>} />}
    {!destination && error && <CodingAgentFeedbackNotice feedback={error} dismiss={() => setError(undefined)} />}
    {!destination && !error && blocked && <FeedbackMessage type="warning" title={t('codingAgent.fullAccessDraftBlocked')} />}
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        <div className={styles.engine}>
          <span className={styles['engine-icon']} aria-hidden="true"><Icon size={23} /></span>
          <strong className={styles['engine-name']}>{name}</strong>
        </div>
        <CodingAgentSettingsNavigation id={id} tabs={tabs} definitions={definitions} tab={tab} select={selectTab}
          className={styles.navigation} orientation={narrow ? 'horizontal' : 'vertical'} />
      </aside>
      <div ref={scroll} className={styles.scroll}>
        {tabs.map(key => <div key={key} id={`${id}-${key}-panel`} role="tabpanel" aria-labelledby={`${id}-${key}`}
          className={styles.pane} tabIndex={tab === key ? 0 : -1} hidden={tab !== key}>
          {key === 'parameters' && <>
            <h2>{t('codingAgent.sessionParameters')}</h2>
            <CodingAgentSessionSummary session={session} />
          </>}
          {key === 'permissions' && <>
            <CodingAgentSessionPermissions session={session} context={context} value={options} disabled={editingDisabled}
              canApply={canApply} fullAccessEnabled={fullAccessEnabled} change={changeOptions} />
            {context?.warnings.map(warning => <Alert key={warning} type="info" showIcon title={warning} />)}
          </>}
          {key === 'context' && <CodingAgentSessionContext usage={usage} workspaceConfig={session.directory ? context : undefined} />}
        </div>)}
      </div>
    </div>
    <footer className={styles.footer}>
      {openGlobalSettings && <div>
        <Popconfirm disabled={!changed} title={t('codingAgent.discardSessionSettings')}
          getPopupContainer={trigger => trigger.parentElement ?? trigger.ownerDocument.body}
          okText={t('codingAgent.discardChanges')} cancelText={t('codingAgent.cancel')} onConfirm={() => dismiss('global')}>
          <Button type="text" className={styles['global-link']} icon={<Settings2 size={15} />} disabled={saving || !!destination}
            onClick={() => { if (!changed) dismiss('global') }}>{t('codingAgent.globalSettings')}</Button>
        </Popconfirm>
      </div>}
      <div className={styles.actions}>
        <Button type="text" disabled={editingDisabled || !changed} onClick={() => changeOptions({})}>{t('codingAgent.resetChanges')}</Button>
        <Button disabled={saving || !!destination} onClick={() => dismiss('session')}>{t('codingAgent.cancel')}</Button>
        <Button type="primary" loading={saving} disabled={!canSave} onClick={() => void submit()}>{t('codingAgent.save')}</Button>
      </div>
    </footer>
  </Modal>
}
