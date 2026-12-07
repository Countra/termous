import type { CredentialInput, CredentialType, CredentialView } from '#entities/credential'
import { TermousApiError } from '#shared/api'
import type { CredentialCommandGateway } from '../api/runtimeGatewayContracts'
import type { LoadMode } from '../model/appDataState'

export function createCredentialCommands(
  api: CredentialCommandGateway,
  load: (mode?: LoadMode) => Promise<void>,
  onCreated: (credential: CredentialView, passphrase?: CredentialView) => boolean,
  onChanged: () => boolean,
) {
  return {
    async createCredential(input: CredentialInput, deviceLocal = false) {
      let credential: CredentialView | undefined
      let passphrase: CredentialView | undefined
      if (input.type === 'private_key' && input.ssh_key_info) {
        const { passphrase_credential_id, ...metadata } = input.metadata
        const bundle = {
          private_key: { name: input.name, vault_id: input.vault_id, secret: input.secret, metadata },
          ssh_key_info: input.ssh_key_info,
          passphrase: input.pending_passphrase,
          passphrase_credential_id: input.pending_passphrase ? undefined : passphrase_credential_id?.trim(),
        }
        const result = deviceLocal ? await api.createPrivateKeyCredentialBundle(bundle, true) : await api.createPrivateKeyCredentialBundle(bundle)
        credential = result?.private_key
        passphrase = result?.passphrase
        if (input.pending_passphrase || passphrase) {
          if (!isCredentialReceipt(passphrase, 'private_key_passphrase')
            || credential?.id === passphrase.id
            || credential?.metadata?.passphrase_credential_id !== passphrase.id) {
            throw invalidReceipt()
          }
        }
      } else {
        credential = deviceLocal ? await api.createCredential(input, true) : await api.createCredential(input)
      }
      if (!isCredentialReceipt(credential, input.type) || !onCreated(credential, passphrase)) throw invalidReceipt()
      return credential
    },
    async updateCredential(id: string, input: CredentialInput) {
      if (input.pending_passphrase) {
        throw new TermousApiError('更新私钥时请选用已保存的口令', 'credential_update_requires_saved_passphrase', 400)
      }
      const credential = await api.updateCredential(id, input)
      if (onChanged()) await load('silent')
      return credential
    },
    async deleteCredential(id: string) {
      await api.deleteCredential(id)
      if (onChanged()) await load('silent')
    },
  }
}

function isCredentialReceipt(value: CredentialView | null | undefined, type: CredentialType): value is CredentialView {
  return !!value && value.type === type && typeof value.id === 'string' && !!value.id.trim()
    && typeof value.name === 'string' && !!value.name.trim() && typeof value.vault_id === 'string'
    && !!value.metadata && typeof value.metadata === 'object' && !Array.isArray(value.metadata)
    && Object.values(value.metadata).every((entry) => typeof entry === 'string')
    && (value.updated_at === undefined || typeof value.updated_at === 'string')
    && Number.isSafeInteger(value.bound_host_count) && value.bound_host_count >= 0
}

function invalidReceipt() {
  return new TermousApiError('无法确认凭据保存结果', 'credential_create_unconfirmed', 0)
}
