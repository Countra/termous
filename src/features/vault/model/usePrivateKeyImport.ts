import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import type { CredentialInput, SSHKeyInspectResult } from '#entities/credential'
import { TermousApiError } from '#shared/api'
import { getTermousBridge } from '#shared/bridge'
import type { CredentialGatewayFactory } from '../api/credentialGateway.ts'
import {
  privateKeyNameFromFile, readDroppedPrivateKeyFile, sshKeyErrorMessage,
  type PrivateKeyImportSource, type PrivateKeyUnlockInput,
} from './sshKeyUi.ts'

export function usePrivateKeyImport(createGateway: CredentialGatewayFactory, setDraft: Dispatch<SetStateAction<CredentialInput>>) {
  const { t } = useTranslation()
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState('')
  const [pendingImport, setPendingImport] = useState<PrivateKeyImportSource | null>(null)
  const gatewayRef = useRef<{ factory: CredentialGatewayFactory; result: ReturnType<CredentialGatewayFactory> } | null>(null)
  const importControllerRef = useRef<AbortController | null>(null)
  const importRevisionRef = useRef(0)

  const getGateway = useCallback(async () => {
    if (gatewayRef.current?.factory === createGateway) return gatewayRef.current.result
    const request = { factory: createGateway, result: createGateway() }
    gatewayRef.current = request
    try {
      return await request.result
    } catch (error) {
      if (gatewayRef.current === request) gatewayRef.current = null
      throw error
    }
  }, [createGateway])

  const clearPendingImport = useCallback(() => {
    importRevisionRef.current += 1
    importControllerRef.current?.abort()
    importControllerRef.current = null
    setImportBusy(false)
    setPendingImport(null)
  }, [])

  const applyImportedKey = useCallback((source: PrivateKeyImportSource, result: SSHKeyInspectResult, unlock?: PrivateKeyUnlockInput) => {
    const importedName = privateKeyNameFromFile(source.fileName, t('vault.sshKey.defaultName'))
    setDraft((current) => {
      const credentialName = current.name.trim() || importedName
      const metadata = { ...current.metadata }
      delete metadata.passphrase_credential_id
      if (result.encrypted && unlock?.source === 'existing') {
        metadata.passphrase_credential_id = unlock.credentialId
      }
      return {
        ...current,
        name: credentialName,
        type: 'private_key',
        secret: source.privateKey,
        metadata,
        ssh_key_info: result.info,
        pending_passphrase: result.encrypted && unlock?.source === 'new'
          ? {
              name: t('vault.sshKey.generatedPassphraseName', { name: credentialName }),
              secret: unlock.passphrase,
            }
          : undefined,
      }
    })
    setImportError('')
    clearPendingImport()
  }, [clearPendingImport, setDraft, t])

  const inspectImportedKey = useCallback(async (source: PrivateKeyImportSource, unlock?: PrivateKeyUnlockInput) => {
    const revision = importRevisionRef.current + 1
    importRevisionRef.current = revision
    importControllerRef.current?.abort()
    const controller = new AbortController()
    importControllerRef.current = controller
    setImportBusy(true)
    setImportError('')
    try {
      const gateway = await getGateway()
      if (revision !== importRevisionRef.current || controller.signal.aborted) {
        return
      }
      const result = await gateway.inspectSSHKey({
        private_key_openssh: source.privateKey,
        passphrase: unlock?.source === 'new' ? unlock.passphrase : undefined,
        passphrase_credential_id: unlock?.source === 'existing' ? unlock.credentialId : undefined,
      }, controller.signal)
      if (revision === importRevisionRef.current) {
        applyImportedKey(source, result, unlock)
      }
    } catch (error) {
      if (revision !== importRevisionRef.current || controller.signal.aborted) {
        return
      }
      if (!unlock && error instanceof TermousApiError && error.code === 'passphrase_required') {
        setPendingImport(source)
        setImportError('')
      } else {
        setImportError(sshKeyErrorMessage(error, t))
      }
    } finally {
      if (revision === importRevisionRef.current) {
        setImportBusy(false)
        importControllerRef.current = null
      }
    }
  }, [applyImportedKey, getGateway, t])

  const beginImport = useCallback(async () => {
    setImportError('')
    const bridge = getTermousBridge()?.sshKeys
    if (!bridge) {
      setImportError(t('vault.sshKey.errors.file_integration_unavailable'))
      return
    }
    const revision = importRevisionRef.current + 1
    importRevisionRef.current = revision
    importControllerRef.current?.abort()
    importControllerRef.current = null
    setImportBusy(true)
    try {
      const selected = await bridge.selectPrivateKey()
      if (revision !== importRevisionRef.current || selected.canceled) {
        return
      }
      if (!selected.file_name || !selected.private_key) {
        setImportError(t('vault.sshKey.errors.private_key_read_failed'))
        return
      }
      await inspectImportedKey({ fileName: selected.file_name, privateKey: selected.private_key })
    } catch (error) {
      if (revision === importRevisionRef.current) {
        setImportError(sshKeyErrorMessage(error, t))
      }
    } finally {
      if (revision === importRevisionRef.current) {
        setImportBusy(false)
      }
    }
  }, [inspectImportedKey, t])

  const beginDroppedImport = useCallback(async (files: File[]) => {
    setImportError('')
    if (files.length !== 1) {
      setImportError(t('vault.sshKey.errors.single_file_required'))
      return
    }

    const revision = importRevisionRef.current + 1
    importRevisionRef.current = revision
    importControllerRef.current?.abort()
    importControllerRef.current = null
    setPendingImport(null)
    setImportBusy(true)
    try {
      const source = await readDroppedPrivateKeyFile(files[0])
      if (revision !== importRevisionRef.current) {
        return
      }
      await inspectImportedKey(source)
    } catch (error) {
      if (revision === importRevisionRef.current) {
        setImportError(sshKeyErrorMessage(error, t))
      }
    } finally {
      if (revision === importRevisionRef.current) {
        setImportBusy(false)
      }
    }
  }, [inspectImportedKey, t])

  const cancelImport = useCallback(() => {
    clearPendingImport()
    setImportError('')
  }, [clearPendingImport])

  useLayoutEffect(() => {
    cancelImport()
    return () => {
      importRevisionRef.current += 1
      importControllerRef.current?.abort()
      importControllerRef.current = null
      gatewayRef.current = null
    }
  }, [cancelImport, createGateway])

  return { getGateway, importBusy, importError, pendingImport, clearImportError: () => setImportError(''),
    beginImport, beginDroppedImport, cancelImport, inspectImportedKey }
}
