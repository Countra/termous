import { Alert, Button } from 'antd'
import {
  Layers3,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { HostAsset } from '#entities/host-asset'
import {
  type HostAccessWorkspaceGateway,
  useSSHProfileReachability,
} from '#features/host-access'
import {
  ConfirmDialog,
  WorkspaceDetectionLoading,
  WorkspaceEmptyState,
} from '#shared/ui'
import type { HostManagementData } from '../model/types.ts'
import type { RequestSSHCredentialCreation } from '../model/useHostCredentialCreation.ts'
import { profileNameError, useHostAccessWorkspaceController, type HostDetailView } from '../model/useHostAccessWorkspaceController.ts'
import { HostAccessProfileDialogs } from './HostAccessProfileDialogs'
import { HostAccessProfileEditor } from './HostAccessProfileEditor'
import { HostProfileCatalog } from './HostProfileCatalog'
import { HostAssetForm } from './HostAssetForm.tsx'
import { HostEditorShell } from './HostEditorShell.tsx'
import styles from './HostAccessWorkspace.module.scss'

interface HostAccessWorkspaceProps {
  host: HostAsset
  data: HostManagementData
  gateway: HostAccessWorkspaceGateway
  openAccessIntentKey?: number
  initialView?: HostDetailView
  initialConnectionSetupConsidered?: boolean
  onAccessIntentHandled?: (key: number) => void
  actionBusy: boolean
  getHostIconUrl: (iconId: string) => string
  onBack: () => void
  onDeleteHost: () => Promise<boolean>
  onCreateGroup: (name: string) => Promise<{ id: string; name: string }>
  onManageProxies: () => void
  onManageIcons: () => void
  onManageEnvironments: (profileId: string) => void
  onDirtyChange: (dirty: boolean) => void
  onProtectedIconIdChange: (iconId: string) => void
  onCreateSSHCredential?: RequestSSHCredentialCreation
}

export function HostAccessWorkspace({
  host,
  data,
  gateway,
  openAccessIntentKey = 0,
  initialView,
  initialConnectionSetupConsidered,
  onAccessIntentHandled,
  actionBusy,
  getHostIconUrl,
  onBack,
  onDeleteHost,
  onCreateGroup,
  onManageProxies,
  onManageIcons,
  onManageEnvironments,
  onDirtyChange,
  onProtectedIconIdChange,
  onCreateSSHCredential,
}: HostAccessWorkspaceProps) {
  const { t } = useTranslation()
  const [deleteHostConfirmOpen, setDeleteHostConfirmOpen] = useState(false)
  const handledAccessIntentKeyRef = useRef(0)
  const contentRef = useRef<HTMLDivElement>(null)
  const controller = useHostAccessWorkspaceController({
    hostId: host.id,
    fallbackHost: host,
    gateway,
    t,
    openAccessIntentKey,
    initialView,
    initialConnectionSetupConsidered,
    onDirtyChange,
    onProtectedIconIdChange,
  })
  const profileReachability = useSSHProfileReachability(
    gateway,
    controller.view === 'access' && controller.editor === null,
  )
  useEffect(() => {
    if (
      openAccessIntentKey <= 0
      || handledAccessIntentKeyRef.current === openAccessIntentKey
    ) {
      return
    }
    handledAccessIntentKeyRef.current = openAccessIntentKey
    onAccessIntentHandled?.(openAccessIntentKey)
  }, [onAccessIntentHandled, openAccessIntentKey])

  const busy = actionBusy || controller.operationBusy
  const catalog = controller.catalog
  if (controller.editor && catalog) {
    return <>
      <HostAccessProfileEditor controller={controller} data={data} busy={busy} getHostIconUrl={getHostIconUrl}
        onManageProxies={onManageProxies} onCreateSSHCredential={onCreateSSHCredential} />
      <HostAccessProfileDialogs controller={controller} data={data} />
    </>
  }

  const overviewError = controller.mutationError || controller.error?.message
  const overview = <>
    {overviewError ? (
      <Alert className={styles.alert} type="error" showIcon title={overviewError}
        action={controller.error ? (
          <Button type="text" size="small" icon={<RefreshCw size={13} />} loading={controller.refreshing}
            disabled={busy} onClick={() => void controller.reload()}>{t('app.retry')}</Button>
        ) : undefined}
      />
    ) : null}
    {renderOverviewBody({ controller, catalog, data, busy, profileReachability, getHostIconUrl, onCreateGroup, onManageIcons, onManageEnvironments, t })}
  </>
  return (
    <>
      <HostEditorShell
        contentRef={contentRef}
        mode="edit"
        title={controller.assetDraft.name.trim() || catalog?.host.name || host.name}
        iconId={controller.assetDraft.icon_id}
        getHostIconUrl={getHostIconUrl}
        activeSection={controller.view === 'asset' ? 'asset' : 'connections'}
        dirty={controller.assetDirty}
        busy={busy}
        onBack={onBack}
        onSectionChange={(section) => controller.requestView(
          section === 'asset' ? 'asset' : 'access',
        )}
        actions={controller.view === 'asset' && catalog ? {
          leading: (
            <Button
              danger
              icon={<Trash2 size={14} />}
              disabled={busy}
              onClick={() => setDeleteHostConfirmOpen(true)}
            >
              {t('app.delete')}
            </Button>
          ),
          saveLabel: t('app.save'),
          saveIcon: <Save size={14} />,
          saveDisabled: !controller.assetDirty
            || Object.values(controller.assetErrors).some(Boolean),
          onDiscard: controller.discardAsset,
          onSave: () => void controller.saveAsset(),
        } : undefined}
      >
        {overview}
      </HostEditorShell>
      <ConfirmDialog
        open={controller.connectionSetupPromptOpen}
        title={t('hosts.connectionSetup.title')}
        description={t('hosts.connectionSetup.description')}
        confirmLabel={t('hosts.connectionSetup.go')}
        cancelLabel={t('hosts.connectionSetup.skip')}
        onConfirm={controller.goToConnectionSetup}
        onCancel={controller.dismissConnectionSetup}
        onAfterClose={() => contentRef.current?.focus()}
      />
      <ConfirmDialog
        open={deleteHostConfirmOpen}
        title={t('hosts.access.deleteHostTitle')}
        width={480}
        description={(
          <div className={styles['delete-summary']}>
            <div className={styles['delete-target']}>
              {t('hosts.access.deleteHostDescription', { name: catalog?.host.name ?? host.name })}
            </div>
            <div>
              <strong className={styles['delete-label']}>{t('hosts.access.deleteHostIncludes')}</strong>
              <ul className={styles['delete-items']}>
                <li>{t('hosts.access.deleteHostProfiles')}</li>
                <li>{t('hosts.access.deleteHostRelated')}</li>
              </ul>
            </div>
            <div>
              <strong className={styles['delete-label']}>{t('hosts.access.deleteHostPreserves')}</strong>
              <div>{t('hosts.access.deleteHostPreservedItems')}</div>
            </div>
            <div className={styles['delete-note']}>{t('hosts.access.deleteHostPrerequisites')}</div>
          </div>
        )}
        confirmLabel={t('hosts.access.deleteHostConfirm')}
        danger
        confirmLoading={actionBusy}
        onCancel={() => setDeleteHostConfirmOpen(false)}
        onConfirm={() => {
          void onDeleteHost().then((deleted) => {
            if (deleted) setDeleteHostConfirmOpen(false)
          })
        }}
      />
      <HostAccessProfileDialogs controller={controller} data={data} />
    </>
  )
}

function renderOverviewBody({
  controller,
  catalog,
  data,
  busy,
  profileReachability,
  getHostIconUrl,
  onCreateGroup,
  onManageIcons,
  onManageEnvironments,
  t,
}: {
  controller: ReturnType<typeof useHostAccessWorkspaceController>
  catalog: ReturnType<typeof useHostAccessWorkspaceController>['catalog']
  data: HostManagementData
  busy: boolean
  profileReachability: ReturnType<typeof useSSHProfileReachability>
  getHostIconUrl: (iconId: string) => string
  onCreateGroup: (name: string) => Promise<{ id: string; name: string }>
  onManageIcons: () => void
  onManageEnvironments: (profileId: string) => void
  t: (key: string, options?: Record<string, unknown>) => string
}) {
  if (controller.loading && !catalog) {
    return <WorkspaceDetectionLoading icon={<Layers3 size={16} />} label={t('hosts.access.loading')} />
  }
  if (!catalog) {
    return (
      <WorkspaceEmptyState
        tone="danger"
        icon={<Layers3 size={20} />}
        title={t('hosts.access.loadFailed')}
        description={controller.error?.message}
        action={(
          <Button icon={<RefreshCw size={14} />} onClick={() => void controller.reload()}>
            {t('app.retry')}
          </Button>
        )}
      />
    )
  }
  if (controller.view === 'asset') {
    return (
      <HostAssetForm
        data={data}
        draft={controller.assetDraft}
        nameError={controller.assetValidationVisible && controller.assetErrors.name
          ? profileNameError(controller.assetDraft.name, t)
          : undefined}
        disabled={busy}
        getHostIconUrl={getHostIconUrl}
        onChange={controller.setAssetDraft}
        onCreateGroup={onCreateGroup}
        onManageIcons={onManageIcons}
      />
    )
  }
  return (
    <HostProfileCatalog
      controller={controller}
      catalog={catalog}
      busy={busy}
      reachability={profileReachability}
      onManageEnvironments={onManageEnvironments}
    />
  )
}
