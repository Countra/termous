import { Alert, Button, Input, Segmented, Select, type InputRef, type RefSelectProps } from 'antd'
import { FileKey2, LockKeyhole } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CredentialView } from '#entities/credential'
import { customSelectStyles } from '#shared/ui'
import type { PrivateKeyUnlockInput } from '../model/sshKeyUi.ts'
import { CredentialDialog } from './CredentialDialog.tsx'
import credentialStyles from './CredentialManagement.module.scss'
import styles from './SSHKeyDialogs.module.scss'

type PassphraseSource = 'existing' | 'new'

interface PrivateKeyPassphraseModalProps {
  open: boolean
  fileName: string
  busy: boolean
  error: string
  credentials: CredentialView[]
  allowNewPassphrase?: boolean
  defaultCredentialId?: string
  onCancel: () => void
  onInputChange: () => void
  onConfirm: (input: PrivateKeyUnlockInput) => void
}

export function PrivateKeyPassphraseModal({
  open,
  fileName,
  busy,
  error,
  credentials,
  allowNewPassphrase = true,
  defaultCredentialId,
  onCancel,
  onInputChange,
  onConfirm,
}: PrivateKeyPassphraseModalProps) {
  const { t } = useTranslation()
  const options = useMemo(
    () => credentials.map((credential) => ({ value: credential.id, label: credential.name })),
    [credentials],
  )
  const [selectedSource, setSelectedSource] = useState<PassphraseSource>()
  const [selectedId, setSelectedId] = useState<string>()
  const [passphrase, setPassphrase] = useState('')
  const inputRef = useRef<InputRef>(null)
  const selectRef = useRef<RefSelectProps>(null)
  const fileNameRef = useRef(fileName)
  const formId = useId()
  const savedPassphraseId = useId()
  const preferredId = defaultCredentialId && options.some((option) => option.value === defaultCredentialId)
    ? defaultCredentialId
    : options[0]?.value
  const source = allowNewPassphrase && (selectedSource === 'new' || options.length === 0) ? 'new' : 'existing'
  const credentialId = selectedId === undefined
    ? preferredId
    : options.find((option) => option.value === selectedId)?.value
  const displayName = open ? fileName : fileNameRef.current

  useLayoutEffect(() => {
    if (open) fileNameRef.current = fileName
  }, [fileName, open])

  const confirm = () => {
    if (busy || !open) return
    if (source === 'existing' && credentialId) {
      onConfirm({ source, credentialId })
    } else if (source === 'new' && passphrase) {
      onConfirm({ source, passphrase })
    }
  }

  return (
    <CredentialDialog
      open={open}
      width={440}
      icon={<LockKeyhole size={18} />}
      title={t('vault.sshKey.importPassphraseTitle')}
      mask={{ closable: !busy }}
      afterOpenChange={(visible) => {
        if (visible) (inputRef.current ?? selectRef.current)?.focus({ preventScroll: true })
      }}
      afterClose={() => {
        setSelectedSource(undefined)
        setSelectedId(undefined)
        setPassphrase('')
      }}
      footer={[
        <Button key="cancel" disabled={busy} onClick={onCancel}>{t('app.cancel')}</Button>,
        <Button key="confirm" type="primary" htmlType="submit" form={formId} loading={busy}
          disabled={busy || !(source === 'existing' ? credentialId : passphrase)}>
          {t('vault.sshKey.verifyAndImport')}
        </Button>,
      ]}
      onCancel={onCancel}
    >
      <form id={formId} className={styles.stack} onSubmit={(event) => {
        event.preventDefault()
        confirm()
      }}>
        <div className={styles['import-file']} title={displayName}>
          <FileKey2 size={16} aria-hidden="true" />
          <span>{displayName}</span>
        </div>
        {allowNewPassphrase && options.length > 0 ? (
          <Segmented<PassphraseSource> block className={styles.segmented} value={source} disabled={busy}
            aria-label={t('vault.sshKey.unlockMethod')}
            options={[
              { value: 'existing', label: t('vault.sshKey.savedPassphrase') },
              { value: 'new', label: t('vault.sshKey.newPassphrase') },
            ]}
            onChange={(value) => {
              setSelectedSource(value)
              onInputChange()
            }}
          />
        ) : null}
        <div className={styles.field}>
          {source === 'existing' ? (
            <Select
              id={savedPassphraseId}
              ref={selectRef}
              aria-label={t('vault.sshKey.savedPassphrase')}
              value={credentialId}
              options={options}
              disabled={busy || options.length === 0}
              className={`${customSelectStyles.select} termous-select`}
              classNames={{ popup: { root: `${customSelectStyles['select-popup']} termous-select-popup ${credentialStyles['credential-passphrase-popup']}` } }}
              placeholder={t('vault.sshKey.savedPassphrasePlaceholder')}
              onChange={(value) => {
                setSelectedId(value)
                onInputChange()
              }}
            />
          ) : (
            <>
              <label htmlFor={savedPassphraseId}>{t('vault.sshKey.passphrase')}</label>
              <Input.Password
                id={savedPassphraseId}
                ref={inputRef}
                name="ssh-key-import-passphrase"
                value={passphrase}
                disabled={busy}
                autoComplete="current-password"
                placeholder={t('vault.sshKey.importPassphrasePlaceholder')}
                onChange={(event) => {
                  setSelectedSource('new')
                  setPassphrase(event.target.value)
                  onInputChange()
                }}
              />
            </>
          )}
          <small>{t(source === 'new' ? 'vault.sshKey.newPassphraseHint'
            : options.length > 0 ? 'vault.sshKey.savedPassphraseHint' : 'vault.sshKey.savedPassphraseRequired')}</small>
        </div>
        {error ? <Alert type="error" showIcon title={error} /> : null}
      </form>
    </CredentialDialog>
  )
}
