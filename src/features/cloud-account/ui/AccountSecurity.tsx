import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Progress } from 'antd'
import { KeyRound, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CloudRekeyStatus, CloudStatus } from '#common/contracts'
import type { CloudGateway } from '#entities/cloud'
import { FeedbackMessage } from '#shared/ui'
import { useCloudReconnect } from '../model/useCloudReconnect'
import { useCloudChanges } from '../model/useCloudChanges'
import { useCloudMFA } from '../model/useCloudMFA'
import { AccountLoading, AccountSection } from './AccountSection'
import { AccountMFA } from './AccountMFA'
import { AccountVerification } from './AccountVerification'
import { AccountRecovery } from './AccountRecovery'
import { AccountPersonalRecovery } from './AccountPersonalRecovery'
import { AccountSessions } from './AccountSessions'
import { AccountStepUpDialog } from './AccountStepUpDialog'
import styles from './CloudAccount.module.scss'

interface Props { api: CloudGateway; status: CloudStatus; busy: boolean; active?: boolean; run: <T>(action: () => Promise<T>) => Promise<T | undefined> }

export function AccountSecurity({ api, status, busy, active = true, run }: Props) {
  const { t } = useTranslation()
  const [rekeyError, setRekeyError] = useState(false)
  const [sessionRefresh, setSessionRefresh] = useState(0)
  const [rekeyLoading, setRekeyLoading] = useState(true)
  const [rekey, setRekey] = useState<CloudRekeyStatus>()
  const [operation, setOperation] = useState<'start' | 'resume' | 'cancel'>()
  const generation = status.generation
  const mfa = useCloudMFA(api, generation)
  const lifetime = useRef<{ api: CloudGateway; generation: string; active: boolean; rekeyRequest: number } | null>(null)
  const loadRekey = useCallback(async () => {
    const scope = lifetime.current
    if (!scope?.active || scope.api !== api || scope.generation !== generation) return
    const request = ++scope.rekeyRequest
    setRekeyLoading(true)
    try {
      const value = await api.rekeyStatus()
      if (scope.active && request === scope.rekeyRequest) { setRekey(value); setRekeyError(false) }
    } catch {
      if (scope.active && request === scope.rekeyRequest) setRekeyError(true)
    } finally {
      if (scope.active && request === scope.rekeyRequest) setRekeyLoading(false)
    }
  }, [api, generation])
  useEffect(() => {
    const scope = { api, generation, active: true, rekeyRequest: 0 }
    lifetime.current = scope
    setRekey(undefined); setRekeyError(false); setOperation(undefined)
    void loadRekey()
    return () => { scope.active = false }
  }, [api, generation, loadRekey])
  useCloudReconnect(api, generation, loadRekey)
  useCloudChanges(api, generation, ['rekey'], loadRekey)
  const changeRekey = async (action: 'start' | 'resume' | 'cancel') => {
    const scope = lifetime.current
    const value = await api.rekey(generation, action)
    if (scope?.active && scope.api === api && scope.generation === generation) {
      // 作业操作返回的状态比操作前发出的后台读取更新。
      scope.rekeyRequest++
      setRekey(value); setRekeyError(false); setRekeyLoading(false)
    }
  }

  return <div className={styles.section}>
    <AccountPersonalRecovery key={generation} api={api} status={status} busy={busy} run={run} />
    <AccountRecovery api={api} status={status} busy={busy} run={run} />
    <AccountMFA api={api} generation={generation} value={mfa.value} loading={mfa.loading} error={mfa.error} busy={busy} accept={mfa.accept} reload={mfa.reload} onChanged={() => setSessionRefresh(value => value + 1)} run={run} />
    <AccountVerification api={api} generation={generation} mfa={mfa.value} unavailable={mfa.loading || mfa.error || !mfa.value} busy={busy} accept={mfa.accept} reload={mfa.reload} run={run} />
    {active && <AccountSessions key={generation} api={api} generation={generation} busy={busy} mfa={mfa} refreshRevision={sessionRefresh} run={run} />}
    <AccountSection title={t('cloud.rekeyTitle')} icon={<KeyRound size={18} />} description={t('cloud.rekeyHint')} extra={<Button size="small" type="text" icon={<RefreshCw size={15} />} loading={rekeyLoading} disabled={busy || rekeyLoading} onClick={() => void loadRekey()}>{t('cloud.refreshRekey')}</Button>}>
      {rekeyError ? <FeedbackMessage type="warning" title={t('cloud.rekeyLoadFailed')} /> : null}
      {!rekey && rekeyLoading ? <AccountLoading /> : <>
        {rekey?.status ? <div className={styles.identity} role="status"><strong>{t(`cloud.rekeyStates.${rekey.status}`)}</strong>{rekey.total > 0 ? <><small>{rekey.completed} / {rekey.total}</small><Progress percent={Math.min(100, Math.max(0, rekey.completed / rekey.total * 100))} showInfo={false} /></> : null}</div> : !rekeyError ? <p className={styles.hint}>{t('cloud.noRekey')}</p> : null}
      </>}
      <div className={styles.actions}>
        <Button disabled={busy || mfa.loading || mfa.error || !mfa.value || rekeyLoading || rekeyError || status.device_status !== 'active' || rekey?.status === 'staging'} onClick={() => setOperation('start')}>{t('cloud.rekeyStart')}</Button>
        <Button disabled={busy || mfa.loading || mfa.error || !mfa.value || rekeyLoading || status.device_status !== 'active'} onClick={() => setOperation('resume')}>{t('cloud.rekeyResume')}</Button>
        {rekey?.status === 'staging' ? <Button danger disabled={busy || mfa.loading || mfa.error || !mfa.value} onClick={() => setOperation('cancel')}>{t('cloud.rekeyCancel')}</Button> : null}
      </div>
    </AccountSection>
    <p className={styles.hint}>{t('cloud.keySafetyHint')}</p>
    {operation ? <AccountStepUpDialog key={`${generation}:${operation}`} api={api} generation={generation} mfa={mfa.value} loading={mfa.loading} unavailable={mfa.error} busy={busy} run={run} accept={mfa.accept} reload={mfa.reload} onUncertain={loadRekey} onClose={() => setOperation(undefined)}
      title={t(operation === 'start' ? 'cloud.rekeyStart' : operation === 'cancel' ? 'cloud.rekeyCancel' : 'cloud.rekeyResume')}
      description={t(operation === 'cancel' ? 'cloud.rekeyCancelHint' : 'cloud.rekeyConfirm')}
      danger={operation === 'cancel'} action={() => changeRekey(operation)} /> : null}
  </div>
}
