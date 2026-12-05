import { Alert, Button, Input, Select, type InputRef } from 'antd'
import { FileKey2, FileUp, Fingerprint, KeyRound, ShieldCheck } from 'lucide-react'
import { useId, useMemo, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import type { CredentialInput, CredentialView } from '#entities/credential'
import { customSelectStyles } from '#shared/ui'
import type { CredentialValidationErrors } from '../model/credentialCatalog.ts'
import { sshKeyAlgorithmSummary } from '../model/sshKeyUi.ts'
import styles from './CredentialManagement.module.scss'
import { PrivateKeyDropTarget } from './PrivateKeyDropTarget.tsx'

interface CredentialFieldsProps {
  layout?: 'workspace' | 'dialog'
  passphrases: CredentialView[]
  draft: CredentialInput
  requireSecret: boolean
  errors: CredentialValidationErrors
  actionBusy: boolean
  importBusy: boolean
  importError: string
  nameInputRef?: Ref<InputRef>
  onChange: (patch: Partial<CredentialInput>) => void
  onImportKey: () => void
  onImportKeyFiles: (files: File[]) => void
  onGenerateKey?: () => void
}

export function CredentialFields({
  layout = 'workspace', passphrases, draft, requireSecret, errors, actionBusy, importBusy, importError, nameInputRef,
  onChange, onImportKey, onImportKeyFiles, onGenerateKey,
}: CredentialFieldsProps) {
  const { t } = useTranslation()
  const nameId = useId()
  const secretId = useId()
  const passphraseId = useId()
  const inDialog = layout === 'dialog'
  const isPrivateKey = draft.type === 'private_key'
  const passphraseOptions = useMemo(
    () => [
      ...(draft.pending_passphrase
        ? [{ value: '__pending__', label: t('vault.sshKey.pendingPassphrase', { name: draft.pending_passphrase.name }) }]
        : []),
      { value: '', label: t('vault.noPassphrase') },
      ...passphrases.map((credential) => ({ value: credential.id, label: credential.name })),
    ],
    [passphrases, draft.pending_passphrase, t],
  )
  const secretLabel = inDialog ? t(`vault.sshCreation.field.${isPrivateKey ? 'privateKey' : 'password'}`) : t('vault.secret')
  const secretPlaceholder = inDialog
    ? t(`vault.sshCreation.placeholder.${isPrivateKey ? 'privateKey' : 'password'}`)
    : t(requireSecret ? 'vault.secretRequiredPlaceholder' : 'vault.secretKeepPlaceholder')
  const passphraseField = isPrivateKey ? (
    <div className={styles['credential-editor-field']}>
      <label id={`${passphraseId}-label`} htmlFor={passphraseId} className={styles['credential-editor-field-label']}>{t('vault.bindPassphrase')}</label>
      <Select
        id={passphraseId}
        aria-labelledby={`${passphraseId}-label`}
        value={draft.pending_passphrase ? '__pending__' : draft.metadata.passphrase_credential_id ?? ''}
        options={passphraseOptions}
        disabled={actionBusy || Boolean(draft.pending_passphrase)}
        className={`${customSelectStyles.select} termous-select`}
        classNames={{ popup: { root: `${customSelectStyles['select-popup']} termous-select-popup ${styles['credential-passphrase-popup']}` } }}
        onChange={(value) => onChange({ metadata: value
          ? { ...draft.metadata, passphrase_credential_id: value }
          : omitKey(draft.metadata, 'passphrase_credential_id') })}
      />
    </div>
  ) : null

  return (
    <div className={inDialog ? styles['credential-dialog-fields'] : styles['credential-editor-grid']}>
      <div className={styles['credential-editor-field']}>
        <label htmlFor={nameId} className={styles['credential-editor-field-label']}>{t('vault.name')}</label>
        <Input
          id={nameId}
          name="credential-name"
          ref={nameInputRef}
          autoComplete="off"
          disabled={actionBusy}
          value={draft.name}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? `${nameId}-error` : undefined}
          status={errors.name ? 'error' : undefined}
          placeholder={t(inDialog ? 'vault.sshCreation.placeholder.name' : 'vault.namePlaceholder')}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        {errors.name ? <small id={`${nameId}-error`} className={styles['credential-editor-field-error']}>{errors.name}</small> : null}
      </div>
      {inDialog ? null : passphraseField}
      <div className={`${styles['credential-editor-field']} ${styles['is-wide']}`}>
        <div className={isPrivateKey || !inDialog ? styles['credential-editor-field-heading'] : undefined}>
          <label htmlFor={secretId} className={styles['credential-editor-field-label']}>{secretLabel}</label>
          {isPrivateKey ? (
            <span className={styles['credential-key-actions']}>
              {onGenerateKey ? (
                <Button size="small" icon={<KeyRound size={14} />} disabled={actionBusy || importBusy} onClick={onGenerateKey}>
                  {t('vault.sshKey.generate')}
                </Button>
              ) : null}
              <Button size="small" icon={<FileUp size={14} />} loading={importBusy} disabled={actionBusy} onClick={onImportKey}>
                {t(inDialog ? 'vault.sshCreation.importFile' : 'vault.importKey')}
              </Button>
            </span>
          ) : null}
        </div>
        {isPrivateKey ? (
          <PrivateKeyDropTarget
            disabled={actionBusy || importBusy}
            activeLabel={t('vault.sshKey.dropActive')}
            onFiles={onImportKeyFiles}
          >
            <Input.TextArea
              name="credential-private-key"
              id={secretId}
              autoComplete="off"
              value={draft.secret}
              rows={inDialog ? 5 : undefined}
              autoSize={inDialog ? false : { minRows: 7, maxRows: 12 }}
              className={inDialog ? styles['credential-dialog-key-input'] : undefined}
              disabled={actionBusy || importBusy}
              aria-invalid={errors.secret ? true : undefined}
              aria-describedby={errors.secret || !inDialog ? `${secretId}-feedback` : undefined}
              status={errors.secret ? 'error' : undefined}
              placeholder={secretPlaceholder}
              onChange={(event) => onChange({
                secret: event.target.value,
                ssh_key_info: undefined,
                pending_passphrase: undefined,
              })}
            />
          </PrivateKeyDropTarget>
        ) : (
          <Input.Password
            name="credential-secret"
            id={secretId}
            autoComplete="new-password"
            disabled={actionBusy}
            value={draft.secret}
            aria-invalid={errors.secret ? true : undefined}
            aria-describedby={errors.secret || !inDialog ? `${secretId}-feedback` : undefined}
            status={errors.secret ? 'error' : undefined}
            placeholder={secretPlaceholder}
            onChange={(event) => onChange({ secret: event.target.value })}
          />
        )}
        {errors.secret ? (
          <small id={`${secretId}-feedback`} className={styles['credential-editor-field-error']}>{errors.secret}</small>
        ) : !inDialog ? (
          <small id={`${secretId}-feedback`} className={styles['credential-editor-field-hint']}>{t(requireSecret ? 'vault.secretRequiredHint' : 'vault.secretKeepHint')}</small>
        ) : null}
        {importError ? <Alert className={styles['credential-import-error']} type="error" showIcon title={importError} /> : null}
        {draft.ssh_key_info ? (
          <div className={styles['credential-key-summary']}>
            <span className={styles['credential-key-summary-icon']}><FileKey2 size={18} aria-hidden="true" /></span>
            <div className={styles['credential-key-summary-main']}>
              <strong>{sshKeyAlgorithmSummary(draft.ssh_key_info, t)}</strong>
              <span><Fingerprint size={13} aria-hidden="true" />{draft.ssh_key_info.fingerprint_sha256}</span>
            </div>
            <span className={styles['credential-key-verified']}><ShieldCheck size={13} />{t('vault.sshKey.verified')}</span>
          </div>
        ) : null}
      </div>
      {inDialog ? passphraseField : null}
    </div>
  )
}

function omitKey(source: Record<string, string>, key: string) {
  const next = { ...source }
  delete next[key]
  return next
}
