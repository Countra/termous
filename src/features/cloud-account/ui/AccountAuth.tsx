import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Form, Segmented } from 'antd'
import { ArrowLeft, CircleCheck, Cloud, KeyRound, QrCode } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CloudGateway } from '#entities/cloud'
import type { CloudLoginChallenge, CloudLoginResult, CloudMFAMethod } from '#common/contracts'
import { isCloudMFAUncertainError } from '#entities/cloud'
import { useCloudDeadline } from '../model/useCloudDeadline'
import { type PendingRegistration, useRegistrationWatch } from '../model/useRegistrationWatch'
import { AccountMFAFields } from './AccountMFAFields'
import { AccountQRLogin } from './AccountQRLogin'
import { AccountAuthFields, type AccountAuthMode, type AccountAuthValues } from './AccountAuthFields'
import { useAccountAuthMotion } from './useAccountAuthMotion'
import styles from './AccountAuth.module.scss'

interface Props {
  api: CloudGateway
  generation: string
  busy: boolean
  email?: string
  reauthenticate?: boolean
  error?: string
  onClearError?: () => void
  onViewChange?: () => void
  trackSignIn?: () => () => void
  run: <T>(action: () => Promise<T>) => Promise<T | undefined>
}

const relatedModes: Record<AccountAuthMode, AccountAuthMode[]> = {
  login: ['register', 'verify-email'],
  register: ['verify-email', 'resend-verification'],
  'verify-email': ['resend-verification'],
  'resend-verification': ['verify-email'],
  'password-reset/request': ['password-reset/confirm'],
  'password-reset/confirm': ['password-reset/request'],
}

export function AccountAuth({ api, generation, busy, run, email: savedEmail, reauthenticate = false, error, onClearError, onViewChange, trackSignIn }: Props) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<AccountAuthMode>('login')
  const [loginMethod, setLoginMethod] = useState<'password' | 'qr'>('password')
  const [notice, setNotice] = useState<AccountAuthMode>()
  const [pending, setPending] = useState<PendingRegistration>()
  const [verified, setVerified] = useState(false)
  const [challenge, setChallenge] = useState<CloudLoginChallenge>()
  const [method, setMethod] = useState<CloudMFAMethod>('totp')
  const [uncertain, setUncertain] = useState(false)
  const [challengeFailure, setChallengeFailure] = useState<string>()
  const [form] = Form.useForm<AccountAuthValues>()
  const [verificationForm] = Form.useForm<{ code: string }>()
  const lifetime = useRef<{ api: CloudGateway; generation: string; active: boolean } | null>(null)
  useEffect(() => {
    if (mode === 'login' && loginMethod === 'qr') return trackSignIn?.()
  }, [mode, loginMethod, trackSignIn])
  useEffect(() => {
    const scope = { api, generation, active: true }
    lifetime.current = scope
    setPending(undefined); setVerified(false)
    setChallenge(undefined); setUncertain(false); setChallengeFailure(undefined); setNotice(undefined); form.resetFields(['password', 'confirmPassword', 'token'])
    return () => { scope.active = false }
  }, [api, generation, form])
  const current = (scope: typeof lifetime.current) => {
    const snapshot = api.getStatus?.()
    return scope?.active && scope.api === api && scope.generation === generation && (!snapshot || snapshot.generation === generation)
  }
  const accept = (result: CloudLoginResult) => {
    if (result.state === 'mfa_required') {
      setChallenge(result.challenge); setMethod(result.challenge.methods.includes('totp') ? 'totp' : 'backup_code'); setUncertain(false); setChallengeFailure(undefined)
    } else setChallenge(undefined)
    form.resetFields(['password', 'confirmPassword', 'token'])
    if (challenge) verificationForm.resetFields()
  }
  const { expired } = useCloudDeadline(challenge, challenge?.expires_at)
  const blocked = expired || uncertain || Boolean(challengeFailure)
  const changeMode = (next: typeof mode) => {
    if (busy) return
    if (next !== 'verify-email' && next !== 'resend-verification') setPending(undefined)
    setVerified(false)
    setMode(next); setLoginMethod('password'); setNotice(undefined); setChallenge(undefined); setUncertain(false); setChallengeFailure(undefined)
    form.resetFields(['password', 'confirmPassword', 'token']); form.setFields([{ name: 'email', errors: [], warnings: [] }]); onClearError?.()
  }
  const completeVerification = (email: string) => {
    changeMode('login')
    form.setFieldValue('email', email)
    setVerified(true)
  }
  const watching = pending && !busy && (notice === 'register' || notice === 'resend-verification' || (mode === 'verify-email' && !notice))
  useRegistrationWatch(watching ? pending : undefined,
    (receipt, signal) => api.registrationVerified(generation, receipt, signal),
    success => {
      if (!pending || !watching || !current(lifetime.current)) return
      if (success) completeVerification(pending.email)
      else setPending(undefined)
    })
  useEffect(() => {
    if (verified && !busy && !challenge) form.focusField('password')
  }, [verified, form, busy, challenge])
  const failure = (code: string) => t(`cloud.errors.${code}`, { defaultValue: t('cloud.operationFailed') })
  const motion = useAccountAuthMotion(challenge ? 'challenge' : notice ? `${mode}:notice` : mode === 'login' ? `login:${loginMethod}` : mode, onViewChange)
  const runSignIn = async (action: () => Promise<void>) => {
    let release: (() => void) | undefined
    try {
      await run(() => {
        release = trackSignIn?.()
        return action()
      })
    } finally {
      // 等待账号操作补读当前状态后再结束本次追踪。
      release?.()
    }
  }

  if (challenge) return <section ref={motion} className={styles.auth}>
    <AuthIntro title={t('cloud.mfa.loginTitle')} busy={busy} onBack={() => {
      const id = challenge.id
      changeMode('login')
      void run(() => api.cancelLogin(generation, id))
    }} />
    {blocked || error ? <Alert showIcon type="warning" title={blocked ? t(challengeFailure ? `cloud.errors.${challengeFailure}` : expired ? 'cloud.mfa.challengeExpired' : 'cloud.mfa.loginUncertain') : failure(error!)} /> : null}
    {/* 验证表单按挑战挂载，卸载时清除验证码，避免访问尚未连接的表单实例。 */}
    <Form className={styles.form} key="mfa-login" name="cloud-mfa-login" form={verificationForm} clearOnDestroy layout="vertical" scrollToFirstError={{ block: 'nearest', focus: true }} requiredMark={false} disabled={busy || blocked} onValuesChange={onClearError} onFinish={(values) => {
      if (busy || blocked) return
      const scope = lifetime.current
      void runSignIn(async () => {
        try {
          const result = await api.verifyLogin(generation, challenge.id, method, values.code)
          if (current(scope)) accept(result)
        } catch (cause) {
          if (current(scope) && isCloudMFAUncertainError(cause)) setUncertain(true)
          else if (current(scope) && cause instanceof Error && ['mfa_challenge_expired', 'mfa_challenge_exhausted'].includes(cause.message)) setChallengeFailure(cause.message)
          throw cause
        }
      })
    }}>
      <AccountMFAFields key={challenge.id} gap={16} method={method} methods={challenge.methods} disabled={busy || blocked} autoFocus onMethodChange={(value) => { setMethod(value); verificationForm.resetFields() }} />
      <Button block size="large" type="primary" htmlType="submit" loading={busy} disabled={blocked}>{t('cloud.mfa.verifyAndLogin')}</Button>
    </Form>
  </section>

  const methodSwitch = mode === 'login' ? <Segmented className={styles.methods} aria-label={t('cloud.login.method')} block value={loginMethod} disabled={busy} options={[
    { value: 'password', label: <span className={styles['method-label']}><KeyRound size={14} aria-hidden="true" />{t('cloud.qr.password')}</span> },
    { value: 'qr', label: <span className={styles['method-label']}><QrCode size={14} aria-hidden="true" />{t('cloud.qr.login')}</span> },
  ]} onChange={value => {
    form.resetFields(['password', 'confirmPassword', 'token'])
    setVerified(false)
    onClearError?.()
    setLoginMethod(value === 'qr' ? 'qr' : 'password')
  }} /> : null

  const nextMode = mode === 'register' || mode === 'resend-verification' ? 'verify-email' : mode === 'password-reset/request' ? 'password-reset/confirm' : 'login'

  return <section ref={motion} className={styles.auth}>
    {!reauthenticate ? <AuthIntro title={mode === 'login' ? t('cloud.welcome') : t(`cloud.auth.${mode}`)}
      hint={verified ? t('cloud.login.verifiedHint') : mode === 'login' ? t('cloud.welcomeHint') : t(`cloud.authHints.${mode}`)} busy={busy}
      onBack={mode !== 'login' ? () => changeMode('login') : undefined} /> : <div className={styles.reconnect}>
      <span className={styles['reconnect-icon']}><Cloud size={20} aria-hidden="true" /></span>
      <div><h3>{t('cloud.login.reconnectTitle')}</h3><p>{t('cloud.login.reconnectHint')}</p></div>
    </div>}
    {!notice ? methodSwitch : null}
    {!notice && error ? <Alert showIcon type="error" title={failure(error)} /> : null}
    {mode === 'login' && loginMethod === 'qr' ? <AccountQRLogin api={api} generation={generation} reauthenticate={reauthenticate} /> : <>
      {notice ? <div className={styles.result} role="status">
        <span className={styles['result-icon']}><CircleCheck size={28} aria-hidden="true" /></span>
        <h3>{t(`cloud.authResults.${notice}`)}</h3>
        {nextMode !== 'login' ? <p>{t(pending ? 'cloud.login.watching' : 'cloud.login.checkMailHint')}</p> : null}
        <Button block size="large" type="primary" onClick={() => changeMode(nextMode)}>{t(nextMode === 'login' ? 'cloud.backToLogin' : `cloud.auth.${nextMode}`)}</Button>
      </div> : null}
      <Form hidden={Boolean(notice)} className={styles.form} key="password-auth" name={reauthenticate ? 'cloud-reauth' : 'cloud-auth'} form={form} initialValues={{ email: savedEmail }} layout="vertical" scrollToFirstError={{ block: 'nearest', focus: true }} disabled={busy} requiredMark={false} onValuesChange={changed => {
        if ('email' in changed) { setPending(undefined); setVerified(false) }
        onClearError?.()
      }} onFinish={(values) => {
        if (busy) return
        const submit = mode === 'login' ? runSignIn : run
        void submit(async () => {
          const scope = lifetime.current
          if (mode === 'login') {
            const result = await api.login(generation, values.email, values.password)
            if (current(scope)) accept(result)
          } else {
            // 仅提交协议字段；确认密码留在本机表单中。
            const receipt = await api.auth(mode, { generation, email: values.email, password: values.password, token: values.token })
            if (!current(scope)) return
            if (mode === 'register' && receipt) {
              setPending({ receipt, email: values.email.trim(), expiresAt: Date.now() + 30 * 60_000 })
            }
            if (mode === 'verify-email' && pending) {
              completeVerification(pending.email)
              return
            }
            setNotice(mode)
            form.resetFields(['password', 'confirmPassword', 'token'])
          }
        })
      }}>
        <AccountAuthFields mode={mode} reauthenticate={reauthenticate} passwordAction={!reauthenticate && mode === 'login'
          ? <Button className={styles.forgot} type="link" size="small" disabled={busy} onClick={() => changeMode('password-reset/request')}>{t('cloud.auth.password-reset/request')}</Button> : undefined} />
        <Button block size="large" type="primary" htmlType="submit" loading={busy}>{t(mode === 'password-reset/request' || mode === 'resend-verification' ? 'cloud.login.sendMail' : `cloud.auth.${mode}`)}</Button>
      </Form>
    </>}
    {!reauthenticate && !notice ? <nav className={styles['auth-links']} aria-label={t('cloud.authOptions')}>
      {relatedModes[mode].map((value) =>
        <span key={value}>{mode === 'login' && value === 'register' ? <span>{t('cloud.login.noAccount')}</span> : null}<Button type="link" size="small" disabled={busy} onClick={() => changeMode(value)}>{t(`cloud.auth.${value}`)}</Button></span>,
      )}
    </nav> : null}
  </section>
}

function AuthIntro({ title, hint, busy, onBack }: { title: string; hint?: string; busy: boolean; onBack?: () => void }) {
  const { t } = useTranslation()
  return <header className={styles.intro}>
    <div className={styles['intro-row']}>
      {onBack ? <Button className={styles.back} type="text" icon={<ArrowLeft size={16} aria-hidden="true" />}
        aria-label={t('cloud.backToLogin')} title={t('cloud.backToLogin')} disabled={busy} onClick={onBack} /> : null}
      <h2>{title}</h2>
    </div>
    {hint ? <p>{hint}</p> : null}
  </header>
}
