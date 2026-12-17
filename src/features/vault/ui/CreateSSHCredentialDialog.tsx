import { Alert, Button, type InputRef } from 'antd'
import { Check, RefreshCw } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  createBlankCredentialInput, credentialTypeIcon, normalizeCredentialInput,
  type CredentialView,
} from '#entities/credential'
import { TermousApiError } from '#shared/api'
import { EditorModeContext } from '#shared/ui'
import type { SSHCredentialCreationGateway } from '../api/credentialGateway.ts'
import { listVaultPassphrases, validateCredentialInput } from '../model/credentialCatalog.ts'
import { usePrivateKeyImport } from '../model/usePrivateKeyImport.ts'
import { CredentialDialog } from './CredentialDialog.tsx'
import { CredentialFields } from './CredentialFields.tsx'
import { PrivateKeyPassphraseModal } from './PrivateKeyPassphraseModal.tsx'
import { SSHKeyGenerationModal } from './SSHKeyGenerationModal.tsx'
import styles from './SSHKeyDialogs.module.scss'

interface Props {
  open: boolean
  type: 'password' | 'private_key'
  credentials: CredentialView[]
  gateway: SSHCredentialCreationGateway
  onSaved: (credential: CredentialView) => void
  onClose: (focusSelector: boolean) => void
  afterClose: () => void
}

type SubmitState = 'editing' | 'saving' | 'uncertain' | 'refreshing'
const rejectedStatuses = new Set([400, 401, 403, 404, 409, 413, 422])

export function CreateSSHCredentialDialog({ open, type, credentials, gateway, onSaved, onClose, afterClose }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(() => createBlankCredentialInput(type))
  const [state, setState] = useState<SubmitState>('editing')
  const [error, setError] = useState('')
  const [generationOpen, setGenerationOpen] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const submittingRef = useRef(false)
  const mountedRef = useRef(false)
  const nameRef = useRef<InputRef>(null)
  const formId = useId()
  const { getGateway, importBusy, importError, pendingImport, cancelImport, clearImportError, beginImport,
    beginDroppedImport, inspectImportedKey } = usePrivateKeyImport(gateway.createKeyGateway, setDraft)
  const passphrases = useMemo(() => listVaultPassphrases(credentials, draft.vault_id), [credentials, draft.vault_id])
  const errors = validateCredentialInput(draft, true, {
    name: t('vault.validation.nameRequired'),
    secret: t(`vault.sshCreation.required.${type}`),
  })
  const busy = state === 'saving' || state === 'refreshing'
  const uncertain = state === 'uncertain' || state === 'refreshing'
  const subdialogOpen = generationOpen || Boolean(pendingImport)
  const Icon = credentialTypeIcon(type)

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const save = async () => {
    if (!open || submittingRef.current || state !== 'editing' || importBusy || subdialogOpen) return
    setSubmitted(true)
    if (errors.name || errors.secret) {
      if (errors.name) nameRef.current?.focus({ preventScroll: true })
      return
    }

    submittingRef.current = true
    setState('saving')
    setError('')
    try {
      const credential = await gateway.create(normalizeCredentialInput(draft))
      if (mountedRef.current) onSaved(credential)
    } catch (cause) {
      if (!mountedRef.current) return
      if (cause instanceof TermousApiError && rejectedStatuses.has(cause.status)) {
        setError(cause.code === 'HTTP_ERROR' ? t('vault.sshCreation.saveFailed') : cause.message)
        setState('editing')
      } else {
        setDraft(createBlankCredentialInput(type))
        setState('uncertain')
      }
    } finally {
      submittingRef.current = false
    }
  }

  const refresh = async () => {
    if (!open || submittingRef.current || state !== 'uncertain') return
    submittingRef.current = true
    setState('refreshing')
    setError('')
    try {
      await gateway.refresh()
      if (mountedRef.current) onClose(true)
    } catch {
      if (mountedRef.current) {
        setError(t('vault.sshCreation.refreshFailed'))
        setState('uncertain')
      }
    } finally {
      submittingRef.current = false
    }
  }

  const cancel = () => {
    if (submittingRef.current || busy || subdialogOpen) return
    cancelImport()
    onClose(false)
  }

  return (
    <CredentialDialog
      open={open}
      width={type === 'private_key' ? 540 : 440}
      icon={<Icon size={18} />}
      title={<EditorModeContext mode="create" label={t('app.add')} title={t(`vault.sshCreation.title.${type}`)} />}
      keyboard={!busy && !subdialogOpen}
      closable={!busy && !subdialogOpen}
      focusable={{ focusTriggerAfterClose: false }}
      afterOpenChange={(visible) => { if (visible) nameRef.current?.focus({ preventScroll: true }) }}
      afterClose={afterClose}
      onCancel={cancel}
      footer={[
        <Button key="cancel" disabled={busy} onClick={cancel}>{t('app.cancel')}</Button>,
        uncertain
          ? <Button key="refresh" type="primary" autoFocus loading={busy} icon={<RefreshCw size={15} />} onClick={() => void refresh()}>
            {t('vault.sshCreation.refresh')}
          </Button>
          : <Button key="save" type="primary" htmlType="submit" form={formId} loading={busy}
            disabled={importBusy || subdialogOpen} icon={<Check size={15} />}>
            {t('vault.sshCreation.saveAndUse')}
          </Button>,
      ]}
    >
      <form id={formId} className={styles.stack} onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void save()
      }}>
        {uncertain ? (
          <Alert type="warning" showIcon title={t('vault.sshCreation.unconfirmed')} description={t('vault.sshCreation.unconfirmedHint')} />
        ) : (
          <CredentialFields layout="dialog" passphrases={passphrases} draft={draft} requireSecret errors={submitted ? errors : {}}
            actionBusy={busy} importBusy={importBusy} importError={pendingImport ? '' : importError}
            nameInputRef={nameRef} onChange={(patch) => {
              setDraft((current) => ({ ...current, ...patch }))
              setError('')
            }}
            onImportKey={() => void beginImport()} onImportKeyFiles={(files) => void beginDroppedImport(files)}
            onGenerateKey={() => setGenerationOpen(true)}
          />
        )}
        {error ? <Alert type="error" showIcon title={error} /> : null}
      </form>
      <PrivateKeyPassphraseModal
        open={open && Boolean(pendingImport)} fileName={pendingImport?.fileName ?? ''} busy={importBusy} error={importError}
        credentials={passphrases} defaultCredentialId={draft.metadata.passphrase_credential_id}
        onCancel={cancelImport} onInputChange={clearImportError}
        onConfirm={(unlock) => { if (pendingImport) void inspectImportedKey(pendingImport, unlock) }}
      />
      <SSHKeyGenerationModal
        open={open && generationOpen} onClose={() => setGenerationOpen(false)}
        onGenerate={async (input, signal) => (await getGateway()).generateSSHKey(input, signal)}
        onApply={(generated) => {
          cancelImport()
          setDraft(generated)
          setError('')
        }}
      />
    </CredentialDialog>
  )
}
