import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CredentialInput, CredentialView, SSHKeyGenerateRequest, SSHKeyPair } from '#entities/credential'
import type { HostAccessCatalog } from '#entities/host-asset'
import type { HostAccessWorkspaceGateway, HostProvisionGateway } from '#features/host-access'
import { TermousApiError } from '#shared/api'
import { HostManagementWorkspace } from './HostManagementWorkspace.tsx'

vi.mock('react-i18next', () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }) }
})

const host = {
  id: 'test-host', name: '实验主机', platform: 'linux' as const, group_id: '', favorite: false, tags: [],
  created_at: '2026-12-05T02:00:00Z', updated_at: '2026-12-05T02:00:00Z',
}
const ssh = {
  id: 'ssh-saved', host_id: host.id, name: '已有 SSH', address: 'test.invalid', port: 22, username: 'tester',
  auth_method: 'password' as const, credential_id: 'previous', fingerprint_policy: 'confirm_on_change',
  is_default: true, sort_order: 0, created_at: host.created_at, updated_at: host.updated_at,
}
const credential: CredentialView = {
  id: 'cred-confirmed', name: '测试凭据', vault_id: 'local', type: 'password', metadata: {}, bound_host_count: 0,
}

function renderWorkspace(existing: boolean) {
  const catalog: HostAccessCatalog = { host, ssh: [ssh], files: [], remote_desktops: [] }
  const file = {
    id: 'file-saved', host_id: host.id, name: 'SFTP', engine: 'sftp' as const, engine_config_version: 1,
    config: { ssh_profile_id: ssh.id }, sftp: { ssh_profile_id: ssh.id }, is_default: true,
    sort_order: 0, created_at: host.created_at, updated_at: host.updated_at,
  }
  const access = {
    provisionHost: vi.fn<HostProvisionGateway['provisionHost']>().mockResolvedValue(catalog),
    loadCatalog: vi.fn().mockResolvedValue(catalog),
    listSSHProfiles: vi.fn().mockResolvedValue(catalog.ssh),
    loadSSHProfileReachability: vi.fn().mockResolvedValue([]),
    sshProfileReachabilityEventsUrl: () => 'ws://127.0.0.1:1',
    createSSHProfile: vi.fn<HostAccessWorkspaceGateway['createSSHProfile']>().mockResolvedValue({ ssh, file }),
    updateSSHProfile: vi.fn<HostAccessWorkspaceGateway['updateSSHProfile']>().mockResolvedValue(ssh),
    refreshSSHProfileReachability: vi.fn(),
    updateHostAsset: vi.fn(),
    deleteSSHProfile: vi.fn(),
    setDefaultSSHProfile: vi.fn(),
    inspectSSHProfileReferences: vi.fn(),
    createFileProfile: vi.fn(),
    updateFileProfile: vi.fn(),
    inspectFileProfileReferences: vi.fn(),
    deleteFileProfile: vi.fn(),
    setDefaultFileProfile: vi.fn(),
    createRemoteDesktopProfile: vi.fn(),
    updateRemoteDesktopProfile: vi.fn(),
    deleteRemoteDesktopProfile: vi.fn(),
    saveRemoteDesktopTargetAuth: vi.fn(),
    deleteRemoteDesktopTargetAuth: vi.fn(),
    setDefaultRemoteDesktopProfile: vi.fn(),
  } satisfies HostAccessWorkspaceGateway & HostProvisionGateway
  const save = vi.fn<(input: CredentialInput) => Promise<CredentialView>>().mockResolvedValue(credential)
  const refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const generateSSHKey = vi.fn<(input: SSHKeyGenerateRequest, signal?: AbortSignal) => Promise<SSHKeyPair>>()
  const keyGateway = { generateSSHKey, inspectSSHKey: vi.fn() }
  const createKeyGateway = async () => keyGateway
  const onNavigationBlockedChange = vi.fn()

  function Workspace() {
    const [credentials, setCredentials] = useState<CredentialView[]>([])
    return (
      <HostManagementWorkspace
        data={{
          hosts: [], hostAssets: existing ? [host] : [], sshAccessProfiles: existing ? [ssh] : [],
          groups: [], proxies: [], credentials, hostIcons: [], sessions: [], fileSessions: [], forwards: [], remoteDesktopSessions: [],
        }}
        selectedHostId={existing ? host.id : ''}
        entryIntent={existing ? { key: 1, mode: 'edit', hostId: host.id } : { key: 1, mode: 'create' }}
        actionBusy={false}
        accessGateway={access}
        credentialCreationGateway={{
          async create(input) {
            const saved = await save(input)
            setCredentials([saved])
            return saved
          },
          async refresh() {
            await refresh()
            setCredentials([credential])
          },
          createKeyGateway,
        }}
        onNavigationBlockedChange={onNavigationBlockedChange}
        onSelectHost={vi.fn()} onDelete={vi.fn()} onCreateGroup={vi.fn()}
        onRenameGroup={vi.fn()} onDeleteGroup={vi.fn()} onReorderGroups={vi.fn()}
        onCreateProxy={vi.fn()} onUpdateProxy={vi.fn()} onDeleteProxy={vi.fn()}
        onUploadHostIcon={vi.fn()} onRenameHostIcon={vi.fn()} onReorderHostIcons={vi.fn()}
        onDeleteHostIcon={vi.fn()} getHostIconUrl={() => ''}
      />
    )
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><Workspace /></ConfigProvider>)
  return { save, refresh, access, generateSSHKey, onNavigationBlockedChange }
}

async function openProfile(mode: 'draft' | 'create' | 'edit') {
  if (mode === 'draft') {
    fireEvent.change(screen.getByRole('textbox', { name: 'hosts.name' }), { target: { value: '新主机草稿' } })
  }
  fireEvent.click(screen.getByRole('tab', { name: 'hosts.access.connectionConfig' }))
  fireEvent.click(await screen.findByRole('button', { name: mode === 'edit' ? `app.edit ${ssh.name}` : 'hosts.access.ssh.add' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'hosts.username' }), { target: { value: 'draft-user' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'hosts.address' }), { target: { value: 'draft.invalid' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'hosts.access.profileName' }), { target: { value: 'SSH 草稿' } })
}

async function fillCredential() {
  fireEvent.click(screen.getByRole('button', { name: 'vault.sshCreation.trigger' }))
  const dialog = await screen.findByRole('dialog', { name: /vault\.sshCreation\.title/ })
  expect(dialog.querySelector('[data-editor-mode="create"]')).toHaveTextContent('app.add')
  fireEvent.change(within(dialog).getByLabelText('vault.name'), { target: { value: '测试凭据' } })
  fireEvent.change(within(dialog).getByLabelText('vault.sshCreation.field.password'), { target: { value: 'fixture-password' } })
  return dialog
}

describe('SSH 主机草稿的原位凭据创建', () => {
  beforeEach(() => vi.stubGlobal('WebSocket', class { close() {} }))
  afterEach(() => vi.unstubAllGlobals())

  it.each(['draft', 'create', 'edit'] as const)('%s 在同一草稿中选用并立即保存', async (mode) => {
    const { save, access, onNavigationBlockedChange } = renderWorkspace(mode !== 'draft')
    await openProfile(mode)
    const saveProfileLabel = mode === 'create' ? 'app.create' : 'app.save'
    const saveProfile = screen.getByRole('button', { name: saveProfileLabel })
    const workspace = saveProfile.closest('.management-workspace')
    const dialog = await fillCredential()
    expect(onNavigationBlockedChange).toHaveBeenLastCalledWith(true)
    expect(workspace).toHaveAttribute('inert')
    expect(saveProfile).not.toHaveClass('ant-btn-loading')

    fireEvent.click(within(dialog).getByRole('button', { name: 'vault.sshCreation.saveAndUse' }))
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'password', name: '测试凭据' }))
    await waitFor(() => expect(onNavigationBlockedChange).toHaveBeenLastCalledWith(false))
    expect(workspace).not.toHaveAttribute('inert')
    expect(screen.getByRole('combobox', { name: 'hosts.credential' })).toHaveFocus()
    expect(screen.getByRole('textbox', { name: 'hosts.username' })).toHaveValue('draft-user')
    fireEvent.click(screen.getByRole('button', { name: saveProfileLabel }))

    const updated = expect.objectContaining({ credential_id: credential.id, address: 'draft.invalid', username: 'draft-user' })
    if (mode === 'draft') {
      expect(access.provisionHost).toHaveBeenCalledWith(expect.objectContaining({ ssh: [updated] }))
    } else if (mode === 'create') {
      expect(access.createSSHProfile).toHaveBeenCalledWith(host.id, updated)
    } else {
      expect(access.updateSSHProfile).toHaveBeenCalledWith(ssh.id, ssh.updated_at, updated)
    }
  })

  it('写入结果待确认时仅刷新目录，保持原草稿和选择', async () => {
    const { save, refresh, onNavigationBlockedChange } = renderWorkspace(false)
    let reject!: (cause: Error) => void
    save.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
    await openProfile('draft')
    const dialog = await fillCredential()
    const primary = within(dialog).getByRole('button', { name: 'vault.sshCreation.saveAndUse' })
    fireEvent.click(primary)
    fireEvent.click(primary)
    await act(async () => reject(new TermousApiError('timeout', 'REQUEST_TIMEOUT', 0)))
    expect(save).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('alert')).toHaveTextContent('vault.sshCreation.unconfirmed')

    fireEvent.click(screen.getByRole('button', { name: 'vault.sshCreation.refresh' }))
    await waitFor(() => expect(onNavigationBlockedChange).toHaveBeenLastCalledWith(false))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('textbox', { name: 'hosts.username' })).toHaveValue('draft-user')
    const selector = screen.getByRole('combobox', { name: 'hosts.credential' }).closest('.ant-select') as HTMLElement
    expect(within(selector).getByText('fields.none')).toBeInTheDocument()
  })

  it('服务明确拒绝后保留输入，取消时恢复新建凭据按钮的焦点', async () => {
    const { save, onNavigationBlockedChange } = renderWorkspace(false)
    save.mockRejectedValueOnce(new TermousApiError('凭据名称不合法', 'validation', 400))
    await openProfile('draft')
    const dialog = await fillCredential()
    fireEvent.click(within(dialog).getByRole('button', { name: 'vault.sshCreation.saveAndUse' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('凭据名称不合法')
    expect(within(dialog).getByLabelText('vault.name')).toHaveValue('测试凭据')
    fireEvent.click(within(dialog).getByRole('button', { name: 'app.cancel' }))
    await waitFor(() => expect(onNavigationBlockedChange).toHaveBeenLastCalledWith(false))
    expect(screen.getByRole('button', { name: 'vault.sshCreation.trigger' })).toHaveFocus()
  })

  it('生成带口令的私钥后回填凭据，保留正在编辑的 SSH 草稿', async () => {
    const { save, access, generateSSHKey, onNavigationBlockedChange } = renderWorkspace(false)
    const privateKey = { ...credential, id: 'new-key', type: 'private_key' as const }
    const info = { algorithm: 'ed25519' as const, fingerprint_sha256: 'fixture-fingerprint', public_key: 'fixture-public-key' }
    generateSSHKey.mockResolvedValueOnce({
      info, encrypted: true, private_key_openssh: 'fixture-private-key', public_key_authorized: 'fixture-public-key',
    })
    save.mockResolvedValueOnce(privateKey)
    await openProfile('draft')
    fireEvent.click(screen.getByRole('radio', { name: 'hosts.auth.private_key' }))
    fireEvent.click(screen.getByRole('button', { name: 'vault.sshCreation.trigger' }))
    const dialog = await screen.findByRole('dialog', { name: /vault\.sshCreation\.title\.private_key/ })
    fireEvent.click(within(dialog).getByRole('button', { name: 'vault.sshKey.generate' }))
    // Ant Design 在测试环境中复用标题 ID，按标题所在的对话框限定查询。
    const generatorTitle = await screen.findByText('vault.sshKey.generatorTitle')
    const generator = within(generatorTitle.closest<HTMLElement>('[role="dialog"]')!)
    fireEvent.click(generator.getByRole('switch', { name: 'vault.sshKey.protectWithPassphrase' }))
    fireEvent.change(generator.getByLabelText('vault.sshKey.passphrase'), { target: { value: 'fixture-passphrase' } })
    fireEvent.change(generator.getByLabelText('vault.sshKey.confirmPassphrase'), { target: { value: 'fixture-passphrase' } })
    fireEvent.click(generator.getByRole('button', { name: 'vault.sshKey.generate' }))
    fireEvent.click(await generator.findByRole('button', { name: 'vault.sshKey.applyToCredential' }))
    expect(generateSSHKey).toHaveBeenCalledExactlyOnceWith({ algorithm: 'ed25519', passphrase: 'fixture-passphrase' }, expect.any(AbortSignal))
    fireEvent.click(within(dialog).getByRole('button', { name: 'vault.sshCreation.saveAndUse' }))

    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'private_key', secret: 'fixture-private-key', ssh_key_info: info,
      pending_passphrase: { name: 'vault.sshKey.generatedPassphraseName', secret: 'fixture-passphrase' },
    }))
    await waitFor(() => expect(onNavigationBlockedChange).toHaveBeenLastCalledWith(false))
    fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
    expect(access.provisionHost).toHaveBeenCalledWith(expect.objectContaining({
      ssh: [expect.objectContaining({ credential_id: privateKey.id, auth_method: 'private_key', username: 'draft-user' })],
    }))
  })
})
