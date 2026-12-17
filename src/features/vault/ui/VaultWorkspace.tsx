import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  createBlankCredentialInput,
  credentialInputsEqual,
  credentialToInput,
  normalizeCredentialInput,
  type CredentialInput,
  type CredentialType,
  type CredentialView,
  type SSHKeyGenerateRequest,
  type SSHKeyPair,
} from '#entities/credential'
import { ConfirmDialog } from '#shared/ui'
import { ManagementWorkspace, type ManagementWorkspaceView } from '#shared/ui'
import {
  type CredentialGatewayFactory,
} from '../api/credentialGateway.ts'
import { listVaultPassphrases, validateCredentialInput } from '../model/credentialCatalog.ts'
import { usePrivateKeyImport } from '../model/usePrivateKeyImport.ts'
import { CredentialCatalog } from './CredentialCatalog'
import { CredentialEditor } from './CredentialEditor'
import { PrivateKeyPassphraseModal } from './PrivateKeyPassphraseModal'
import { SSHKeyGenerationModal } from './SSHKeyGenerationModal'

export interface VaultWorkspaceProps {
  className?: string
  credentials: CredentialView[]
  actionBusy: boolean
  onSave: (id: string | null, input: CredentialInput) => Promise<CredentialView | undefined>
  onDelete: (id: string) => Promise<boolean | undefined>
  onDirtyChange: (dirty: boolean) => void
  createGateway: CredentialGatewayFactory
}

type CredentialIntent =
  | { type: 'select'; credentialId: string }
  | { type: 'create' }
  | { type: 'back' }
  | { type: 'generate' }
  | { type: 'change_type'; credentialType: CredentialType }

export function VaultWorkspace({
  className,
  credentials,
  actionBusy,
  onSave,
  onDelete,
  onDirtyChange,
  createGateway,
}: VaultWorkspaceProps) {
  const { t } = useTranslation()
  const initialInput = createBlankCredentialInput()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<CredentialInput>(initialInput)
  const [baseline, setBaseline] = useState<CredentialInput>(initialInput)
  const [activeView, setActiveView] = useState<ManagementWorkspaceView>('catalog')
  const [pendingIntent, setPendingIntent] = useState<CredentialIntent | null>(null)
  const [generationOpen, setGenerationOpen] = useState(false)
  const { getGateway, importBusy, importError, pendingImport, cancelImport, clearImportError,
    beginImport, beginDroppedImport, inspectImportedKey } = usePrivateKeyImport(createGateway, setDraft)
  const dirty = useMemo(() => !credentialInputsEqual(draft, baseline), [baseline, draft])
  const editingCredential = useMemo(
    () => credentials.find((credential) => credential.id === editingId),
    [credentials, editingId],
  )
  const passphraseCredentials = useMemo(
    () => listVaultPassphrases(credentials, draft.vault_id),
    [credentials, draft.vault_id],
  )
  const requireSecret = !editingCredential || draft.type !== editingCredential.type
  const errors = useMemo(() => validateCredentialInput(draft, requireSecret, {
    name: t('vault.validation.nameRequired'),
    secret: t('vault.validation.secretRequired'),
  }), [draft, requireSecret, t])

  const loadCredential = useCallback((credential: CredentialView) => {
    const input = credentialToInput(credential)
    setEditingId(credential.id)
    setDraft(input)
    setBaseline(input)
    setActiveView('editor')
  }, [])

  const loadCredentialById = useCallback((credentialId: string) => {
    const credential = credentials.find((item) => item.id === credentialId)
    if (credential) {
      loadCredential(credential)
    }
  }, [credentials, loadCredential])

  const startCreate = useCallback(() => {
    const input = createBlankCredentialInput()
    setEditingId(null)
    setDraft(input)
    setBaseline(input)
    setActiveView('editor')
  }, [])

  const applyPrivateKeyDraft = useCallback((input: CredentialInput) => {
    setEditingId(null)
    setDraft(input)
    setBaseline(createBlankCredentialInput('private_key'))
    cancelImport()
    setActiveView('editor')
  }, [cancelImport])

  const applyIntent = useCallback(async (intent: CredentialIntent) => {
    cancelImport()
    if (intent.type === 'select') {
      loadCredentialById(intent.credentialId)
      return
    }
    if (intent.type === 'create') {
      startCreate()
      return
    }
    if (intent.type === 'generate') {
      setGenerationOpen(true)
      return
    }
    if (intent.type === 'change_type') {
      setDraft({
        ...baseline,
        type: intent.credentialType,
        secret: '',
        metadata: {},
        ssh_key_info: undefined,
        pending_passphrase: undefined,
      })
      return
    }
    setDraft(baseline)
    setActiveView('catalog')
  }, [baseline, cancelImport, loadCredentialById, startCreate])

  const requestIntent = useCallback((intent: CredentialIntent) => {
    if (intent.type === 'select' && intent.credentialId === editingId) {
      setActiveView('editor')
      return
    }
    if (dirty) {
      setPendingIntent(intent)
      return
    }
    void applyIntent(intent)
  }, [applyIntent, dirty, editingId])

  useEffect(() => {
    if (!editingCredential || dirty) {
      return
    }
    const next = credentialToInput(editingCredential)
    if (!credentialInputsEqual(next, baseline)) {
      setDraft(next)
      setBaseline(next)
    }
  }, [baseline, dirty, editingCredential])

  useLayoutEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => () => onDirtyChange(false), [onDirtyChange])

  const save = async () => {
    const saved = await onSave(editingId, normalizeCredentialInput(draft))
    if (saved) {
      loadCredential(saved)
    }
  }

  const removeCurrentCredential = async () => {
    if (!editingId || editingCredential?.bound_host_count) {
      return
    }
    const currentIndex = credentials.findIndex((credential) => credential.id === editingId)
    const removed = await onDelete(editingId)
    if (!removed) {
      return
    }
    const remaining = credentials.filter((credential) => credential.id !== editingId)
    const next = remaining[Math.min(currentIndex, remaining.length - 1)]
    if (next) {
      loadCredential(next)
    } else {
      const empty = createBlankCredentialInput()
      setEditingId(null)
      setDraft(empty)
      setBaseline(empty)
      setActiveView('catalog')
    }
  }

  return (
    <>
      <ManagementWorkspace
        className={className}
        activeView={activeView}
        catalogLabel={t('vault.list')}
        editorLabel={t('vault.editor')}
        catalog={(
          <CredentialCatalog
            credentials={credentials}
            selectedCredentialId={editingId}
            actionBusy={actionBusy}
            onSelect={(credentialId) => requestIntent({ type: 'select', credentialId })}
            onCreate={() => requestIntent({ type: 'create' })}
            onGenerateKey={() => requestIntent({ type: 'generate' })}
          />
        )}
        editor={(
          <CredentialEditor
            passphrases={passphraseCredentials}
            editingCredential={editingCredential}
            draft={draft}
            dirty={dirty}
            requireSecret={requireSecret}
            errors={errors}
            actionBusy={actionBusy}
            importBusy={importBusy}
            importError={pendingImport ? '' : importError}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
            onTypeChange={(credentialType) => requestIntent({ type: 'change_type', credentialType })}
            onBack={() => requestIntent({ type: 'back' })}
            onSave={() => void save()}
            onDelete={() => void removeCurrentCredential()}
            onDiscard={() => setDraft(baseline)}
            onImportKey={() => void beginImport()}
            onImportKeyFiles={(files) => void beginDroppedImport(files)}
          />
        )}
      />
      <ConfirmDialog
        open={Boolean(pendingIntent)}
        title={t('vault.unsavedTitle')}
        description={t('vault.unsavedDescription')}
        confirmLabel={t('vault.discardAndContinue')}
        cancelLabel={t('app.cancel')}
        danger
        onCancel={() => setPendingIntent(null)}
        onConfirm={() => {
          const intent = pendingIntent
          setPendingIntent(null)
          if (intent) {
            void applyIntent(intent)
          }
        }}
      />
      <SSHKeyGenerationModal
        open={generationOpen}
        onClose={() => setGenerationOpen(false)}
        onGenerate={async (input: SSHKeyGenerateRequest, signal: AbortSignal): Promise<SSHKeyPair> => {
          const gateway = await getGateway()
          return gateway.generateSSHKey(input, signal)
        }}
        onApply={applyPrivateKeyDraft}
      />
      <PrivateKeyPassphraseModal
        open={Boolean(pendingImport)}
        fileName={pendingImport?.fileName ?? ''}
        busy={importBusy}
        error={importError}
        credentials={passphraseCredentials}
        allowNewPassphrase={editingId === null}
        defaultCredentialId={draft.metadata.passphrase_credential_id}
        onCancel={cancelImport}
        onInputChange={clearImportError}
        onConfirm={(unlock) => {
          if (pendingImport) {
            void inspectImportedKey(pendingImport, unlock)
          }
        }}
      />
    </>
  )
}
