import { Button, Popconfirm, Radio, Tooltip } from 'antd'
import { ArrowLeft, DatabaseZap, KeyRound, Plus, Save, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  credentialTypeIcon,
  type CredentialInput,
  type CredentialType,
  type CredentialView,
} from '#entities/credential'
import { ConnectionActionButton, EditorModeContext, ManagementPanel } from '#shared/ui'
import type { CredentialValidationErrors } from '../model/credentialCatalog.ts'
import styles from './CredentialManagement.module.scss'
import { CredentialFields } from './CredentialFields.tsx'

interface CredentialEditorProps {
  passphrases: CredentialView[]
  editingCredential?: CredentialView
  draft: CredentialInput
  dirty: boolean
  requireSecret: boolean
  errors: CredentialValidationErrors
  actionBusy: boolean
  importBusy: boolean
  importError: string
  onChange: (patch: Partial<CredentialInput>) => void
  onTypeChange: (type: CredentialType) => void
  onBack: () => void
  onSave: () => void
  onDelete: () => void
  onDiscard: () => void
  onImportKey: () => void
  onImportKeyFiles: (files: File[]) => void
}

export function CredentialEditor({
  passphrases,
  editingCredential,
  draft,
  dirty,
  requireSecret,
  errors,
  actionBusy,
  importBusy,
  importError,
  onChange,
  onTypeChange,
  onBack,
  onSave,
  onDelete,
  onDiscard,
  onImportKey,
  onImportKeyFiles,
}: CredentialEditorProps) {
  const { t } = useTranslation()
  const Icon = credentialTypeIcon(draft.type)
  const displayName = draft.name.trim()
    || editingCredential?.name.trim()
    || t('vault.newCredential')
  const hasErrors = Object.values(errors).some(Boolean)
  const visibleErrors = dirty ? errors : {}
  const deleteBlocked = Boolean(editingCredential?.bound_host_count)

  const changeType = (type: CredentialType) => {
    if (type === draft.type) {
      return
    }
    onTypeChange(type)
  }

  return (
    <ManagementPanel
      className={styles['credential-editor']}
      bodyClassName={styles['credential-editor-body']}
      data-tour="credential-editor"
      header={(
        <div className={styles['credential-editor-heading']}>
          <Button type="text" className={styles['credential-editor-back']} data-tour="credential-back" icon={<ArrowLeft size={17} />} aria-label={t('vault.backToList')} onClick={onBack} />
          <span className={[
            styles['credential-editor-avatar'],
            draft.type === 'private_key_passphrase' ? styles['is-private-key-passphrase'] : '',
          ].filter(Boolean).join(' ')}><Icon size={21} aria-hidden="true" /></span>
          <EditorModeContext
            className={styles['credential-editor-title']}
            mode={editingCredential ? 'edit' : 'create'}
            label={t(editingCredential ? 'app.edit' : 'app.add')}
            title={<Tooltip title={displayName}><h2>{displayName}</h2></Tooltip>}
          />
          {dirty || editingCredential ? (
            <span className={[styles['credential-editor-state'], dirty ? styles['is-dirty'] : ''].filter(Boolean).join(' ')}>
              {dirty ? t('vault.unsaved') : t('vault.saved')}
            </span>
          ) : null}
        </div>
      )}
      footer={(
        <div className={styles['credential-editor-footer-actions']}>
          {editingCredential ? (
            <Tooltip title={deleteBlocked ? t('vault.deleteHint') : undefined}>
              <span>
                <Popconfirm
                  title={t('app.confirmDelete')}
                  description={t('vault.deleteConfirmHint')}
                  okText={t('app.delete')}
                  cancelText={t('app.cancel')}
                  disabled={deleteBlocked || actionBusy || importBusy}
                  onConfirm={onDelete}
                >
                  <Button danger icon={<Trash2 size={15} />} disabled={deleteBlocked || actionBusy || importBusy}>{t('app.delete')}</Button>
                </Popconfirm>
              </span>
            </Tooltip>
          ) : null}
          <span className={styles['credential-editor-footer-spacer']} />
          <Button disabled={!dirty || actionBusy || importBusy} onClick={onDiscard}>{t('vault.discard')}</Button>
          <ConnectionActionButton
            disabled={!dirty || hasErrors || actionBusy || importBusy}
            loading={actionBusy}
            icon={editingCredential ? <Save size={15} /> : <Plus size={15} />}
            onClick={onSave}
          >
            {t(editingCredential ? 'app.save' : 'app.create')}
          </ConnectionActionButton>
        </div>
      )}
    >
      <CredentialEditorSection icon={<KeyRound size={16} />} title={t('vault.typeSection')}>
        <Radio.Group
          className={styles['credential-type-options']}
          value={draft.type}
          onChange={(event) => changeType(event.target.value as CredentialType)}
        >
          {(['password', 'private_key', 'private_key_passphrase'] as CredentialType[]).map((type) => {
            const TypeIcon = credentialTypeIcon(type)
            return (
              <Radio.Button key={type} value={type}>
                <TypeIcon size={16} aria-hidden="true" />
                <span>{t(`vault.typeName.${type}`)}</span>
              </Radio.Button>
            )
          })}
        </Radio.Group>
        <p className={styles['credential-type-description']}>{t(`vault.typeHint.${draft.type}`)}</p>
      </CredentialEditorSection>

      <CredentialEditorSection icon={<DatabaseZap size={16} />} title={t('vault.detailsSection')}>
        <CredentialFields
          passphrases={passphrases}
          draft={draft}
          requireSecret={requireSecret}
          errors={visibleErrors}
          actionBusy={actionBusy}
          importBusy={importBusy}
          importError={importError}
          onChange={onChange}
          onImportKey={onImportKey}
          onImportKeyFiles={onImportKeyFiles}
        />
      </CredentialEditorSection>

    </ManagementPanel>
  )
}

function CredentialEditorSection({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className={styles['credential-editor-section']}>
      <div className={styles['credential-editor-section-title']}><span>{icon}</span><h3>{title}</h3></div>
      {children}
    </section>
  )
}
