import { Alert, Button, Input, Segmented, Switch, type InputRef } from 'antd'
import { Check, Copy, Download, FileKey2, KeyRound, RotateCcw } from 'lucide-react'
import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildPrivateKeyDraft,
  type CredentialInput,
  type SSHKeyAlgorithm,
  type SSHKeyECDSACurve,
  type SSHKeyGenerateRequest,
  type SSHKeyPair,
} from '#entities/credential'
import { getTermousBridge } from '#shared/bridge'
import { sshKeyAlgorithmSummary, sshKeyErrorMessage } from '../model/sshKeyUi.ts'
import { CredentialDialog } from './CredentialDialog.tsx'
import styles from './SSHKeyDialogs.module.scss'

interface SSHKeyGenerationModalProps {
  open: boolean
  onClose: () => void
  onGenerate: (input: SSHKeyGenerateRequest, signal: AbortSignal) => Promise<SSHKeyPair>
  onApply: (draft: CredentialInput) => void
}

type GenerationStage = 'configure' | 'result'

export function SSHKeyGenerationModal({ open, onClose, onGenerate, onApply }: SSHKeyGenerationModalProps) {
  const { t } = useTranslation()
  const [stage, setStage] = useState<GenerationStage>('configure')
  const [name, setName] = useState(() => t('vault.sshKey.defaultName'))
  const [algorithm, setAlgorithm] = useState<SSHKeyAlgorithm>('ed25519')
  const [rsaBits, setRsaBits] = useState<3072 | 4096>(3072)
  const [ecdsaCurve, setEcdsaCurve] = useState<SSHKeyECDSACurve>('p256')
  const [comment, setComment] = useState('')
  const [protectWithPassphrase, setProtectWithPassphrase] = useState(false)
  const [passphrase, setPassphrase] = useState('')
  const [passphraseConfirm, setPassphraseConfirm] = useState('')
  const [pair, setPair] = useState<SSHKeyPair | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [resultMessage, setResultMessage] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const requestRevisionRef = useRef(0)
  const nameRef = useRef<InputRef>(null)
  const formId = useId()

  const clearSecrets = useCallback(() => {
    setPassphrase('')
    setPassphraseConfirm('')
    setPair(null)
  }, [])

  const cancelGeneration = useCallback(() => {
    requestRevisionRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
  }, [])

  const reset = useCallback(() => {
    cancelGeneration()
    setStage('configure')
    setName(t('vault.sshKey.defaultName'))
    setAlgorithm('ed25519')
    setRsaBits(3072)
    setEcdsaCurve('p256')
    setComment('')
    setProtectWithPassphrase(false)
    setBusy(false)
    setError('')
    setResultMessage('')
    clearSecrets()
  }, [cancelGeneration, clearSecrets, t])

  useLayoutEffect(() => {
    if (open) {
      reset()
    }
    return cancelGeneration
  }, [cancelGeneration, open, reset])

  const close = () => {
    cancelGeneration()
    onClose()
  }

  const generate = async () => {
    if (!open || abortRef.current) return
    const normalizedName = name.trim()
    if (!normalizedName) {
      setError(t('vault.sshKey.errors.name_required'))
      nameRef.current?.focus({ preventScroll: true })
      return
    }
    if (protectWithPassphrase && !passphrase) {
      setError(t('vault.sshKey.errors.passphrase_empty'))
      return
    }
    if (protectWithPassphrase && passphrase !== passphraseConfirm) {
      setError(t('vault.sshKey.errors.passphrase_mismatch'))
      return
    }

    requestRevisionRef.current += 1
    const revision = requestRevisionRef.current
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setError('')
    setResultMessage('')
    try {
      const input: SSHKeyGenerateRequest = {
        algorithm,
        comment: comment.trim() || undefined,
        passphrase: protectWithPassphrase ? passphrase : undefined,
      }
      if (algorithm === 'rsa') {
        input.rsa_bits = rsaBits
      }
      if (algorithm === 'ecdsa') {
        input.ecdsa_curve = ecdsaCurve
      }
      const generated = await onGenerate(input, controller.signal)
      if (revision !== requestRevisionRef.current) {
        return
      }
      setPair(generated)
      setStage('result')
    } catch (generateError) {
      if (revision === requestRevisionRef.current && !controller.signal.aborted) {
        setError(sshKeyErrorMessage(generateError, t))
      }
    } finally {
      if (revision === requestRevisionRef.current) {
        setBusy(false)
        abortRef.current = null
      }
    }
  }

  const copyPublicKey = async () => {
    if (!pair) {
      return
    }
    const revision = requestRevisionRef.current
    try {
      const clipboardBridge = getTermousBridge()?.clipboard
      if (clipboardBridge) {
        await clipboardBridge.writeText(pair.public_key_authorized)
      } else {
        await navigator.clipboard.writeText(pair.public_key_authorized)
      }
      if (revision === requestRevisionRef.current) setResultMessage(t('vault.sshKey.publicKeyCopied'))
    } catch {
      if (revision === requestRevisionRef.current) setError(t('vault.sshKey.errors.clipboard_failed'))
    }
  }

  const savePublicKey = async () => {
    const sshKeysBridge = getTermousBridge()?.sshKeys
    if (!pair || !sshKeysBridge) {
      setError(t('vault.sshKey.errors.file_integration_unavailable'))
      return
    }
    const revision = requestRevisionRef.current
    try {
      const saved = await sshKeysBridge.savePublicKey({
        suggestedName: name,
        content: pair.public_key_authorized,
      })
      if (!saved.canceled && revision === requestRevisionRef.current) {
        setResultMessage(t('vault.sshKey.publicKeySaved', { name: saved.file_name }))
      }
    } catch (saveError) {
      if (revision === requestRevisionRef.current) setError(sshKeyErrorMessage(saveError, t))
    }
  }

  const saveKeyPair = async () => {
    const sshKeysBridge = getTermousBridge()?.sshKeys
    if (!pair || !sshKeysBridge) {
      setError(t('vault.sshKey.errors.file_integration_unavailable'))
      return
    }
    const revision = requestRevisionRef.current
    try {
      const saved = await sshKeysBridge.saveKeyPair({
        suggestedName: name,
        privateKey: pair.private_key_openssh,
        publicKey: pair.public_key_authorized,
      })
      if (!saved.canceled && revision === requestRevisionRef.current) {
        setResultMessage(t('vault.sshKey.keyPairSaved', {
          privateName: saved.file_name,
          publicName: saved.public_file_name,
        }))
      }
    } catch (saveError) {
      if (revision === requestRevisionRef.current) setError(sshKeyErrorMessage(saveError, t))
    }
  }

  const apply = () => {
    if (!pair) {
      return
    }
    onApply(buildPrivateKeyDraft(
      name,
      pair.private_key_openssh,
      pair.info,
      pair.encrypted ? passphrase : undefined,
      t('vault.sshKey.generatedPassphraseName', { name: name.trim() }),
    ))
    close()
  }

  const configure = stage === 'configure'
  const footer = configure ? [
    <Button key="cancel" onClick={close}>{t('app.cancel')}</Button>,
    <Button key="generate" type="primary" htmlType="submit" form={formId} loading={busy} disabled={busy}>
      {t('vault.sshKey.generate')}
    </Button>,
  ] : [
    <Button key="regenerate" icon={<RotateCcw size={14} />} onClick={() => {
      cancelGeneration()
      setStage('configure')
      setPair(null)
      setError('')
      setResultMessage('')
    }}>
      {t('vault.sshKey.backToConfigure')}
    </Button>,
    <Button key="apply" type="primary" onClick={apply}>{t('vault.sshKey.applyToCredential')}</Button>,
  ]

  return (
    <CredentialDialog
      open={open}
      width={592}
      icon={configure ? <KeyRound size={18} /> : <FileKey2 size={18} />}
      title={t(configure ? 'vault.sshKey.generatorTitle' : 'vault.sshKey.resultTitle')}
      mask={{ closable: !busy }}
      footer={footer}
      afterOpenChange={(visible) => { if (visible) nameRef.current?.focus({ preventScroll: true }) }}
      afterClose={reset}
      onCancel={close}
    >
      <div className={styles.stack}>
        {configure ? (
          <form id={formId} className={styles['config-form']} onSubmit={(event) => {
            event.preventDefault()
            void generate()
          }}>
            <label className={styles.field}>
              <span>{t('vault.sshKey.credentialName')}</span>
              <Input ref={nameRef} name="ssh-key-credential-name" value={name} maxLength={120} disabled={busy}
                placeholder={t('vault.sshKey.namePlaceholder')} onChange={(event) => setName(event.target.value)} />
            </label>
            <div className={styles.field}>
              <span>{t('vault.sshKey.algorithmLabel')}</span>
              <Segmented<SSHKeyAlgorithm> block className={styles.segmented} value={algorithm} disabled={busy}
                aria-label={t('vault.sshKey.algorithmLabel')}
                options={[
                  { value: 'ed25519', label: 'Ed25519' },
                  { value: 'rsa', label: 'RSA' },
                  { value: 'ecdsa', label: 'ECDSA' },
                ]}
                onChange={setAlgorithm}
              />
            </div>
            {algorithm === 'rsa' ? (
              <div className={styles.field}>
                <span>{t('vault.sshKey.rsaBits')}</span>
                <Segmented<3072 | 4096> block className={styles.segmented} value={rsaBits} disabled={busy}
                  aria-label={t('vault.sshKey.rsaBits')} options={[3072, 4096]} onChange={setRsaBits} />
              </div>
            ) : null}
            {algorithm === 'ecdsa' ? (
              <div className={styles.field}>
                <span>{t('vault.sshKey.ecdsaCurve')}</span>
                <Segmented<SSHKeyECDSACurve> block className={styles.segmented} value={ecdsaCurve} disabled={busy}
                  aria-label={t('vault.sshKey.ecdsaCurve')} options={['p256', 'p384', 'p521']} onChange={setEcdsaCurve} />
              </div>
            ) : null}
            <label className={[styles.field, algorithm === 'ed25519' ? styles.wide : ''].filter(Boolean).join(' ')}>
              <span>{t('vault.sshKey.comment')}</span>
              <Input name="ssh-key-comment" value={comment} maxLength={255} disabled={busy}
                placeholder={t('vault.sshKey.commentPlaceholder')} onChange={(event) => setComment(event.target.value)} />
            </label>
            <div className={styles['passphrase-setting']}>
              <span>{t('vault.sshKey.protectWithPassphrase')}</span>
              <Switch checked={protectWithPassphrase} disabled={busy} aria-label={t('vault.sshKey.protectWithPassphrase')}
                onChange={(checked) => {
                  setProtectWithPassphrase(checked)
                  if (!checked) {
                    setPassphrase('')
                    setPassphraseConfirm('')
                  }
                }} />
            </div>
            {protectWithPassphrase ? (
              <>
                <label className={styles.field}>
                  <span>{t('vault.sshKey.passphrase')}</span>
                  <Input.Password name="ssh-key-passphrase" value={passphrase} disabled={busy} autoComplete="new-password"
                    onChange={(event) => setPassphrase(event.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>{t('vault.sshKey.confirmPassphrase')}</span>
                  <Input.Password name="ssh-key-passphrase-confirmation" value={passphraseConfirm} disabled={busy} autoComplete="new-password"
                    onChange={(event) => setPassphraseConfirm(event.target.value)} />
                </label>
              </>
            ) : null}
          </form>
        ) : pair ? (
          <div className={styles.stack}>
            <div className={styles['result-identity']}>
              <strong>{name.trim()}</strong>
              <span>{sshKeyAlgorithmSummary(pair.info, t)}</span>
            </div>
            <dl className={styles['result-details']}>
              <div><dt>{t('vault.sshKey.fingerprint')}</dt><dd><code>{pair.info.fingerprint_sha256}</code></dd></div>
              <div><dt>{t('vault.sshKey.protection')}</dt><dd>{pair.encrypted ? t('vault.sshKey.passphraseProtected') : t('vault.sshKey.unencrypted')}</dd></div>
            </dl>
            <div className={styles['public-key']}>
              <div className={styles['public-key-header']}>
                <div><strong>{t('vault.sshKey.publicKey')}</strong><small>{t('vault.sshKey.publicKeyHint')}</small></div>
                <Button size="small" icon={<Copy size={14} />} onClick={() => void copyPublicKey()}>{t('vault.sshKey.copyPublicKey')}</Button>
              </div>
              <pre>{pair.public_key_authorized}</pre>
            </div>
            <div className={styles['export-actions']}>
              <Button size="small" icon={<Download size={14} />} onClick={() => void savePublicKey()}>{t('vault.sshKey.savePublicKey')}</Button>
              <Button size="small" icon={<FileKey2 size={14} />} onClick={() => void saveKeyPair()}>{t('vault.sshKey.saveKeyPair')}</Button>
            </div>
            {resultMessage ? <div className={styles['result-message']} role="status"><Check size={14} />{resultMessage}</div> : null}
          </div>
        ) : null}
        {error ? <Alert type="error" showIcon title={error} /> : null}
      </div>
    </CredentialDialog>
  )
}
