import { Button } from 'antd'
import { ArrowRight, GitFork, LockKeyhole, RotateCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './CodingAgentSessionContinue.module.scss'

export function CodingAgentSessionContinue({ inUse, continuing, forking, continueDisabled, forkDisabled, onContinue, onFork }: {
  inUse: boolean
  continuing: boolean
  forking: boolean
  continueDisabled: boolean
  forkDisabled: boolean
  onContinue: () => void
  onFork: () => void
}) {
  const { t } = useTranslation()
  const continueLabel = t(inUse ? 'codingAgent.retry' : 'codingAgent.resume')
  return <div className={styles.panel} data-in-use={inUse || undefined}>
    <div className={styles.copy} role="status">
      {inUse && <LockKeyhole size={17} aria-hidden="true" />}
      <div className={styles.text}>
        <strong>{t(continuing ? 'codingAgent.continuingSession' : inUse ? 'codingAgent.sessionInUse' : 'codingAgent.readOnlySession')}</strong>
        {!continuing && <span>{t(inUse ? 'codingAgent.sessionInUseHint' : 'codingAgent.confirmResume')}</span>}
      </div>
    </div>
    <div className={styles.actions}>
      <Button className={styles.continue} type={inUse ? 'text' : 'default'} loading={continuing} aria-label={continueLabel}
        disabled={continueDisabled && !continuing} onClick={onContinue}
        icon={inUse ? <RotateCw size={13} aria-hidden="true" /> : undefined}>
        {continueLabel}
        {!inUse && !continuing && <ArrowRight size={14} aria-hidden="true" />}
      </Button>
      {inUse && <Button type="text" loading={forking} aria-label={t('codingAgent.fork')} disabled={forkDisabled && !forking} onClick={onFork}
        icon={<GitFork size={14} aria-hidden="true" />}>{t('codingAgent.fork')}</Button>}
    </div>
  </div>
}
