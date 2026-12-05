import { fireEvent, render, screen, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, it, vi } from 'vitest'
import type { CredentialView } from '#entities/credential'
import { PrivateKeyPassphraseModal } from './PrivateKeyPassphraseModal.tsx'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const options: CredentialView[] = [
  {
    id: 'fixture-passphrase', name: '测试口令', vault_id: 'local', type: 'private_key_passphrase', metadata: {}, bound_host_count: 0,
  },
  {
    id: 'linked-passphrase', name: '已关联的口令', vault_id: 'local', type: 'private_key_passphrase', metadata: {}, bound_host_count: 1,
  },
]

function renderPassphraseDialog(allowNewPassphrase = true) {
  const onConfirm = vi.fn()
  const dialog = (credentials: CredentialView[]) => (
    <ConfigProvider theme={{ token: { motion: false } }}>
      <PrivateKeyPassphraseModal
        open fileName="fixture-key.pem" busy={false} error="" credentials={credentials}
        allowNewPassphrase={allowNewPassphrase} defaultCredentialId="linked-passphrase"
        onCancel={vi.fn()} onInputChange={vi.fn()} onConfirm={onConfirm}
      />
    </ConfigProvider>
  )
  const { rerender } = render(dialog([]))
  return { onConfirm, setCredentials: (credentials: CredentialView[]) => rerender(dialog(credentials)) }
}

it('目录刷新时保留已经输入的私钥口令', async () => {
  const { onConfirm, setCredentials } = renderPassphraseDialog()
  const panel = await screen.findByRole('dialog')
  fireEvent.change(within(panel).getByLabelText('vault.sshKey.passphrase'), { target: { value: 'fixture-value' } })

  setCredentials(options)

  expect(within(panel).getByLabelText('vault.sshKey.passphrase')).toHaveValue('fixture-value')
  fireEvent.click(within(panel).getByRole('button', { name: 'vault.sshKey.verifyAndImport' }))
  expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ source: 'new', passphrase: 'fixture-value' })
})

it('重新导入已有私钥时提示保存口令，目录就绪后优先选用已关联的口令', async () => {
  const { onConfirm, setCredentials } = renderPassphraseDialog(false)
  const panel = within(await screen.findByRole('dialog'))
  const confirm = panel.getByRole('button', { name: 'vault.sshKey.verifyAndImport' })
  expect(panel.getByText('vault.sshKey.savedPassphraseRequired')).toBeInTheDocument()
  expect(panel.getByRole('combobox', { name: 'vault.sshKey.savedPassphrase' })).toBeDisabled()
  expect(panel.queryByLabelText('vault.sshKey.passphrase')).not.toBeInTheDocument()
  expect(confirm).toBeDisabled()

  setCredentials(options)

  expect(panel.getByText('已关联的口令')).toBeInTheDocument()
  fireEvent.click(confirm)
  expect(onConfirm).toHaveBeenCalledExactlyOnceWith({ source: 'existing', credentialId: 'linked-passphrase' })
})
