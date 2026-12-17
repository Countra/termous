import { Button, Checkbox, Modal, Tag } from 'antd'
import { Download, FolderOpen } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SkillInstallBridge, SkillInstallClient, SkillInstallPlan, SkillInstallResult } from '#common/contracts'
import type { SkillFeedback } from '#shared/skill-installation'
import { CustomSelect } from '#shared/ui'
import { McpSkillInstallResultList } from './McpSkillInstallResultList'
import styles from './McpSkillInstallDialog.module.scss'

export function McpSkillInstallDialog({ gateway, open, onClose, afterClose, onChanged, onFeedback }: {
  gateway: SkillInstallBridge
  open: boolean
  onClose: () => void
  afterClose: () => void
  onChanged: () => void
  onFeedback: (feedback: SkillFeedback | undefined) => void
}) {
  const { t } = useTranslation()
  const [client, setClient] = useState<SkillInstallClient>('codex')
  const [plan, setPlan] = useState<SkillInstallPlan | null>(null)
  const [destination, setDestination] = useState('')
  const [replace, setReplace] = useState(false)
  const [busy, setBusy] = useState<'select' | 'install' | 'remember' | null>(null)
  const [result, setResult] = useState<SkillInstallResult>()
  const [remembered, setRemembered] = useState(false)
  const busyRef = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const finishWrite = () => {
    busyRef.current = false
    if (mounted.current) {
      setPlan(null)
      setBusy(null)
    }
    onChanged()
  }
  const resetSelection = () => {
    setPlan(null)
    setDestination('')
    setReplace(false)
    setResult(undefined)
    setRemembered(false)
  }

  const choose = async () => {
    if (!open || busyRef.current) return
    busyRef.current = true
    setBusy('select')
    onFeedback(undefined)
    try {
      const response = await gateway.selectDirectory(client)
      if (!mounted.current) return
      if (!response.ok) {
        resetSelection()
        onFeedback({ kind: 'error', operation: 'directory', error: response.error })
        return
      }
      if (response.value) {
        resetSelection()
        setPlan(response.value)
        setDestination(response.value.target_directory)
      }
    } catch {
      if (mounted.current) {
        resetSelection()
        onFeedback({ kind: 'error', operation: 'directory', error: 'io_error' })
      }
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(null)
    }
  }
  const install = async () => {
    if (!open || busyRef.current || !plan) return
    busyRef.current = true
    setBusy('install')
    onFeedback(undefined)
    try {
      const response = await gateway.install({ plan_id: plan.id, policy: replace ? 'replace' : 'skip' })
      if (response.ok) {
        if (mounted.current) setResult(response.value)
        onFeedback({ kind: 'install', result: response.value })
      } else {
        onFeedback({ kind: 'error', operation: 'install', error: response.error })
      }
    } catch {
      onFeedback({ kind: 'error', operation: 'install', error: 'io_error' })
    } finally {
      finishWrite()
    }
  }
  const remember = async () => {
    if (!open || busyRef.current || !plan || !gateway.management) return
    busyRef.current = true
    setBusy('remember')
    onFeedback(undefined)
    try {
      const response = await gateway.management.remember(plan.id)
      if (response.ok) {
        onFeedback({ kind: 'remembered' })
        if (mounted.current) setRemembered(true)
      } else {
        onFeedback({ kind: 'error', error: response.error })
      }
    } catch {
      onFeedback({ kind: 'error', error: 'io_error' })
    } finally {
      finishWrite()
    }
  }
  const conflicts = plan?.skills.filter((skill) => skill.exists).length ?? 0
  const close = () => { if (!busyRef.current) onClose() }
  return (
    <Modal open={open} centered width={620} rootClassName={styles.modal}
      title={<div className={styles.title}>
        <span aria-hidden="true"><Download size={18} /></span>
        <strong>{t('settings.mcp.skills.install')}</strong>
      </div>}
      onCancel={close} afterClose={afterClose} focusable={{ focusTriggerAfterClose: false }}
      closable={!busy} keyboard={!busy} mask={{ closable: !busy }}
      footer={[
        <Button key="close" onClick={close} disabled={Boolean(busy)}>{t(result || remembered ? 'app.close' : 'app.cancel')}</Button>,
        gateway.management && conflicts > 0 ? <Button key="remember" disabled={Boolean(busy)} loading={busy === 'remember'}
          onClick={() => void remember()}>{t('settings.mcp.skills.manage.remember')}</Button> : null,
        <Button key="install" type="primary" icon={<Download size={15} />} loading={busy === 'install'}
          disabled={!plan || Boolean(busy)} onClick={() => void install()}>{t('settings.mcp.skills.install')}</Button>,
      ]}>
      <div className={styles.body}>
        <p className={styles.hint}>{t('settings.mcp.skills.hint')}</p>
        <CustomSelect label={t('settings.mcp.skills.client')} value={client} disabled={Boolean(busy)}
          options={[
            { value: 'codex', label: 'Codex', description: '.agents/skills' },
            { value: 'claude-code', label: 'Claude Code', description: '.claude/skills' },
            { value: 'custom', label: t('settings.mcp.skills.custom'), description: t('settings.mcp.skills.customHint') },
          ]} onChange={(value) => {
            setClient(value as SkillInstallClient)
            resetSelection()
            onFeedback(undefined)
          }} />
        <div className={styles.directory}>
          <div><strong>{t('settings.mcp.skills.directory')}</strong><p>{t(`settings.mcp.skills.directoryHint.${client}`)}</p></div>
          <Button icon={<FolderOpen size={15} />} loading={busy === 'select'} disabled={Boolean(busy)} onClick={() => void choose()}>
            {t('settings.mcp.skills.choose')}
          </Button>
        </div>
        {destination ? <div className={styles.destination}>
          <span>{t('settings.mcp.skills.destination')}</span>
          <code>{destination}</code>
        </div> : null}
        {plan ? <>
          <ul className={styles.skills} aria-label={t('settings.mcp.skills.contents')}>
            {plan.skills.map((skill) => <li key={skill.name}><code>{skill.name}</code>
              <Tag>{t(skill.exists ? 'settings.mcp.skills.exists' : 'settings.mcp.skills.new')}</Tag>
            </li>)}
          </ul>
          {conflicts > 0 ? <div className={styles.conflict}>
            <Checkbox checked={replace} disabled={Boolean(busy)} onChange={(event) => setReplace(event.target.checked)}>
              {t('settings.mcp.skills.replace', { count: conflicts })}
            </Checkbox>
            <p>{t(replace ? 'settings.mcp.skills.replaceHint' : 'settings.mcp.skills.skipHint')}</p>
          </div> : null}
        </> : null}
        {result && <McpSkillInstallResultList result={result} />}
      </div>
    </Modal>
  )
}
