import type { Dispatch, SetStateAction } from 'react'
import type { CredentialView } from '#entities/credential'
import { TermousApiError } from '#shared/api'
import type { AppDataSnapshotGateway } from '../api/runtimeGatewayContracts'
import type { AppData } from './appData'

type CredentialCatalogGateway = Pick<AppDataSnapshotGateway, 'credentials'>

export function createCredentialCatalog(initialGateway: CredentialCatalogGateway, setData: Dispatch<SetStateAction<AppData>>) {
  let gateway: CredentialCatalogGateway | null = initialGateway
  let writeRevision = 0
  let readSequence = 0
  let appliedSequence = 0
  let pendingRefresh: { gateway: CredentialCatalogGateway; promise: Promise<void> } | null = null

  function beginRead(from: CredentialCatalogGateway) {
    return { gateway: from, writeRevision, sequence: ++readSequence }
  }

  function isReadCurrent(read: ReturnType<typeof beginRead>) {
    return read.gateway === gateway && read.writeRevision === writeRevision
  }

  function acceptRead(read: ReturnType<typeof beginRead>) {
    if (!isReadCurrent(read) || read.sequence <= appliedSequence) return false
    appliedSequence = read.sequence
    return true
  }

  function markWrite(from: CredentialCatalogGateway) {
    if (from !== gateway) return false
    writeRevision++
    return true
  }

  function acceptCreated(from: CredentialCatalogGateway, credential: CredentialView, passphrase?: CredentialView) {
    if (!markWrite(from)) return false
    setData((current) => ({ ...current, credentials: mergeCreatedCredential(current.credentials, credential, passphrase) }))
    return true
  }

  async function readCredentials(from: CredentialCatalogGateway) {
    while (from === gateway) {
      const read = beginRead(from)
      try {
        const credentials = await from.credentials()
        // 若读取期间又有写入，使用写入后的目录。
        if (!isReadCurrent(read)) continue
        if (!Array.isArray(credentials)) {
          throw new TermousApiError('凭据目录响应无效', 'credential_catalog_invalid', 0)
        }
        if (acceptRead(read)) setData((current) => ({ ...current, credentials }))
        return
      } catch (error) {
        if (isReadCurrent(read)) throw error
      }
    }
    throw new TermousApiError('凭据目录所属的运行实例已切换', 'credential_runtime_changed', 0)
  }

  return {
    setGateway(next: CredentialCatalogGateway | null) {
      if (next === gateway) return
      gateway = next
      writeRevision++
    },
    beginRead,
    isReadCurrent,
    acceptRead,
    markWrite,
    acceptCreated,
    refresh(from: CredentialCatalogGateway, { fresh = false } = {}) {
      // 核对未确认的保存结果时，查询必须在用户发起核对后开始。
      if (!fresh && pendingRefresh?.gateway === from) return pendingRefresh.promise
      const promise = readCredentials(from).finally(() => {
        if (pendingRefresh?.promise === promise) pendingRefresh = null
      })
      pendingRefresh = { gateway: from, promise }
      return promise
    },
  }
}

function mergeCreatedCredential(current: CredentialView[], credential: CredentialView, passphrase?: CredentialView) {
  const byId = new Map(current.map((item) => [item.id, item]))
  byId.set(credential.id, credential)
  if (passphrase) byId.set(passphrase.id, passphrase)

  const passphraseId = credential.type === 'private_key' ? credential.metadata.passphrase_credential_id?.trim() : undefined
  const linkedPassphrase = passphraseId ? byId.get(passphraseId) : undefined
  if (linkedPassphrase?.type === 'private_key_passphrase') {
    // 创建回执缺少重新统计的引用数，至少保留目录已知的私钥引用，避免误开放删除。
    let knownReferences = 0
    for (const item of byId.values()) {
      if (item.type === 'private_key' && item.metadata?.passphrase_credential_id?.trim() === linkedPassphrase.id) {
        knownReferences++
      }
    }
    if (knownReferences > linkedPassphrase.bound_host_count) {
      byId.set(linkedPassphrase.id, { ...linkedPassphrase, bound_host_count: knownReferences })
    }
  }

  return [...byId.values()].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
}
