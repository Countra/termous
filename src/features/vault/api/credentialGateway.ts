import type {
  CredentialInput,
  CredentialView,
  SSHKeyGenerateRequest,
  SSHKeyInspectRequest,
  SSHKeyInspectResult,
  SSHKeyPair,
} from '#entities/credential'

export interface CredentialGateway {
  generateSSHKey(input: SSHKeyGenerateRequest, signal?: AbortSignal): Promise<SSHKeyPair>
  inspectSSHKey(input: SSHKeyInspectRequest, signal?: AbortSignal): Promise<SSHKeyInspectResult>
}

export type CredentialGatewayFactory = () => Promise<CredentialGateway>

export interface SSHCredentialCreationGateway {
  create: (input: CredentialInput) => Promise<CredentialView>
  refresh: () => Promise<void>
  createKeyGateway: CredentialGatewayFactory
}
