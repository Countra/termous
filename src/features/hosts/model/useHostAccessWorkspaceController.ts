import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FileAccessProfileReferences } from '#entities/file-access-profile'
import type { RemoteDesktopAccessProfile, RemoteDesktopProtocol } from '#entities/remote-desktop'
import {
  fileAccessProfileEditorDraftsEqual,
  getFileAccessProfileEditor,
  listFileAccessProfileEditors,
  type FileAccessProfileEditorDraft,
  type FileAccessProfileEditorErrors,
} from '#features/manage-file-access'
import {
  hostAssetInputsEqual,
  hostAssetToInput,
  normalizeHostAssetInput,
  validateHostAssetInput,
  type HostAsset,
  type HostAssetInput,
} from '#entities/host-asset'
import {
  createSSHAccessProfileDraft,
  normalizeSSHAccessProfileDraft,
  selectDefaultSSHAccessProfile,
  sshAccessProfileDraftsEqual,
  sshAccessProfileToDraft,
  validateSSHAccessProfileDraft,
  type SSHAccessProfileDraft,
  type SSHAccessProfileReferences,
} from '#entities/ssh-access-profile'
import { TermousApiError } from '#shared/api'
import {
  type HostAccessManagementGateway,
  type HostAccessProfileEditorIntent,
  useHostAccessCatalog,
} from '#features/host-access'
import {
  createVNCTargetAuthDraft,
  createRemoteDesktopAccessProfileDraft,
  isVNCTargetAuthDraftDirty,
  normalizeRemoteDesktopAccessProfileDraft,
  persistVNCProfile,
  validateVNCTargetAuthDraft,
  validateRemoteDesktopAccessProfileDraft,
  VNCTargetAuthPersistenceError,
  remoteDesktopAccessProfileDraftsEqual,
  remoteDesktopAccessProfileToDraft,
  type VNCTargetAuthDraft,
  type RemoteDesktopAccessProfileDraft,
} from '#features/manage-remote-desktop'
import { localConnectionAddress } from './localConnections'

export type HostDetailView = 'asset' | 'access'

export function profileNameError(name: string, t: (key: string) => string) {
  if (!name.trim()) return t('hosts.access.errors.required')
  if (Array.from(name.trim()).length > 80) return t('hosts.access.errors.tooLong')
  return undefined
}

type PendingNavigation =
  | { type: 'view'; view: HostDetailView }
  | { type: 'editor'; intent: HostAccessProfileEditorIntent }
  | { type: 'close-editor' }

export type ProfileDeleteTarget =
  | { kind: 'ssh'; profileId: string; references: SSHAccessProfileReferences }
  | { kind: 'file'; profileId: string; references: FileAccessProfileReferences }
  | { kind: 'remote_desktop'; profileId: string }

interface ControllerOptions {
  hostId: string
  fallbackHost?: HostAsset
  gateway: HostAccessManagementGateway
  t: (key: string, options?: Record<string, unknown>) => string
  openAccessIntentKey?: number
  initialView?: HostDetailView
  initialConnectionSetupConsidered?: boolean
  profilesOnly?: boolean
  onDirtyChange?: (dirty: boolean) => void
  onProtectedIconIdChange?: (iconId: string) => void
}

export function useHostAccessWorkspaceController({
  hostId,
  fallbackHost,
  gateway,
  t,
  openAccessIntentKey = 0,
  initialView = 'asset',
  initialConnectionSetupConsidered = false,
  profilesOnly = false,
  onDirtyChange,
  onProtectedIconIdChange,
}: ControllerOptions) {
  const catalogState = useHostAccessCatalog(hostId, gateway)
  const reloadCatalog = catalogState.reload
  const [view, setView] = useState<HostDetailView>(initialView)
  const initialAssetDraft = useMemo<HostAssetInput>(() => fallbackHost ? hostAssetToInput(fallbackHost) : {
    name: '', platform: 'linux', icon_id: '', group_id: '', tags: [], favorite: false, note: '',
  }, [fallbackHost])
  const [assetDraft, setAssetDraft] = useState<HostAssetInput>(initialAssetDraft)
  const [assetBaseline, setAssetBaseline] = useState<HostAssetInput>(initialAssetDraft)
  const appliedAssetRevisionRef = useRef('')
  const [assetSubmitted, setAssetSubmitted] = useState(false)
  const [editor, setEditor] = useState<HostAccessProfileEditorIntent | null>(null)
  const [sshDraft, setSSHDraft] = useState<SSHAccessProfileDraft>(createSSHAccessProfileDraft)
  const [sshBaseline, setSSHBaseline] = useState<SSHAccessProfileDraft>(createSSHAccessProfileDraft)
  const initialFileDraft = useMemo(() => createFileDraft(hostId, []), [hostId])
  const [fileDraft, setFileDraft] = useState<FileAccessProfileEditorDraft>(initialFileDraft)
  const [fileBaseline, setFileBaseline] = useState<FileAccessProfileEditorDraft>(initialFileDraft)
  const [vncDraft, setVNCDraft] = useState<RemoteDesktopAccessProfileDraft>(() => createRemoteDesktopAccessProfileDraft())
  const [vncBaseline, setVNCBaseline] = useState<RemoteDesktopAccessProfileDraft>(() => createRemoteDesktopAccessProfileDraft())
  const [vncTargetAuthDraft, setVNCTargetAuthDraft] = useState<VNCTargetAuthDraft>(
    createVNCTargetAuthDraft,
  )
  const [vncPersistedProfile, setVNCPersistedProfile] = useState<RemoteDesktopAccessProfile | null>(null)
  const [profileSubmitted, setProfileSubmitted] = useState(false)
  const [operationBusy, setOperationBusy] = useState(false)
  const operationBusyRef = useRef(false)
  const [mutationError, setMutationError] = useState('')
  const [pendingNavigation, setPendingNavigation] = useState<PendingNavigation | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ProfileDeleteTarget | null>(null)
  const consumedAccessIntentKeyRef = useRef(0)
  const [connectionSetupPromptOpen, setConnectionSetupPromptOpen] = useState(false)
  const connectionSetupConsideredRef = useRef(initialConnectionSetupConsidered || initialView === 'access')
  const pendingConnectionSetupRef = useRef(false)

  const dismissConnectionSetup = useCallback(() => {
    connectionSetupConsideredRef.current = true
    pendingConnectionSetupRef.current = false
    setConnectionSetupPromptOpen(false)
  }, [])

  useEffect(() => {
    const catalog = catalogState.catalog
    if (!pendingConnectionSetupRef.current || connectionSetupConsideredRef.current
      || !catalog || catalog.host.id !== hostId || catalogState.loading
      || catalogState.refreshing || catalogState.error || operationBusy) return
    // 仅使用保存后成功读取的目录；刷新失败留待重试，不能把未知连接状态视为空。
    pendingConnectionSetupRef.current = false
    connectionSetupConsideredRef.current = true
    if (catalog.ssh.length + catalog.files.length + catalog.remote_desktops.length === 0) {
      setConnectionSetupPromptOpen(true)
    }
  }, [catalogState.catalog, catalogState.error, catalogState.loading, catalogState.refreshing, hostId, operationBusy])

  const assetDirty = useMemo(
    () => !hostAssetInputsEqual(assetDraft, assetBaseline),
    [assetBaseline, assetDraft],
  )
  const profileDirty = useMemo(() => {
    if (!editor) return false
    if (editor.kind === 'ssh') return !sshAccessProfileDraftsEqual(sshDraft, sshBaseline)
    if (editor.kind === 'file') return !fileAccessProfileEditorDraftsEqual(fileDraft, fileBaseline)
    return !remoteDesktopAccessProfileDraftsEqual(vncDraft, vncBaseline)
      || isVNCTargetAuthDraftDirty(vncTargetAuthDraft)
  }, [editor, fileBaseline, fileDraft, sshBaseline, sshDraft, vncBaseline, vncDraft, vncTargetAuthDraft])
  const dirty = assetDirty || profileDirty
  const assetValidationVisible = assetSubmitted || assetDirty
  const profileValidationVisible = profileSubmitted || profileDirty
  const sshErrors = useMemo(
    () => validateSSHAccessProfileDraft(sshDraft, editor?.kind === 'ssh' && editor.mode === 'edit' ? editor.profileId : ''),
    [editor, sshDraft],
  )
  const fileEditorDefinition = useMemo(
    () => getFileAccessProfileEditor(fileDraft.engine),
    [fileDraft.engine],
  )
  const fileErrors = useMemo<FileAccessProfileEditorErrors>(() => (
    fileEditorDefinition?.validate(fileDraft, catalogState.catalog?.ssh ?? []) ?? {}
  ), [catalogState.catalog?.ssh, fileDraft, fileEditorDefinition])
  const vncErrors = useMemo(() => validateRemoteDesktopAccessProfileDraft(
    vncDraft,
    new Set(catalogState.catalog?.ssh.map((profile) => profile.id) ?? []),
  ), [catalogState.catalog?.ssh, vncDraft])
  const vncTargetAuthError = useMemo(
    () => validateVNCTargetAuthDraft(vncTargetAuthDraft),
    [vncTargetAuthDraft],
  )
  const assetErrors = useMemo(() => validateHostAssetInput(assetDraft), [assetDraft])

  useEffect(() => {
    const host = catalogState.catalog?.host
    if (!host || assetDirty || operationBusyRef.current) return
    if (isStaleOrAppliedAssetRevision(host.updated_at, appliedAssetRevisionRef.current)) return
    const next = hostAssetToInput(host)
    appliedAssetRevisionRef.current = host.updated_at
    // 目录提交后、effect 执行前可能已有编辑入队，按最新草稿复核，避免覆盖用户输入。
    setAssetDraft((current) => hostAssetInputsEqual(current, assetBaseline) ? next : current)
    setAssetBaseline(next)
  }, [assetBaseline, assetDirty, catalogState.catalog?.host, operationBusy])

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    onProtectedIconIdChange?.(assetDirty ? assetDraft.icon_id : '')
  }, [assetDirty, assetDraft.icon_id, onProtectedIconIdChange])

  useEffect(() => {
    if (editor?.kind !== 'remote_desktop' || editor.mode !== 'edit') return
    const source = catalogState.catalog?.remote_desktops.find(
      (profile) => profile.id === editor.profileId,
    )
    if (!source || !isProfileRevisionNewer(source, vncPersistedProfile)) return
    setVNCPersistedProfile(source)
  }, [catalogState.catalog?.remote_desktops, editor, vncPersistedProfile])

  const toPublicError = useCallback((error: unknown) => {
    if (error instanceof TermousApiError && error.status === 409) {
      return t('hosts.access.conflict')
    }
    return error instanceof Error ? error.message : t('app.error')
  }, [t])

  const applyEditor = useCallback((intent: HostAccessProfileEditorIntent) => {
    const catalog = catalogState.catalog
    if (!catalog) return
    setMutationError('')
    setProfileSubmitted(false)
    setVNCTargetAuthDraft(createVNCTargetAuthDraft())
    setVNCPersistedProfile(null)
    if (intent.kind === 'ssh') {
      const source = intent.mode === 'edit'
        ? catalog.ssh.find((profile) => profile.id === intent.profileId)
        : undefined
      if (intent.mode === 'edit' && !source) {
        setMutationError(t('hosts.access.errors.profileMissing'))
        return
      }
      const next = source ? sshAccessProfileToDraft(source) : createSSHAccessProfileDraft()
      if (intent.mode === 'create' && profilesOnly) {
        next.address = intent.endpoint?.address ?? localConnectionAddress
        next.port = intent.endpoint?.port ?? 22
      }
      setSSHDraft(next)
      setSSHBaseline(next)
    } else if (intent.kind === 'file') {
      const profile = intent.mode === 'edit'
        ? catalog.files.find((item) => item.id === intent.profileId)
        : undefined
      if (intent.mode === 'edit' && !profile) {
        setMutationError(t('hosts.access.errors.profileMissing'))
        return
      }
      const definition = profile
        ? getFileAccessProfileEditor(profile.engine, profile.engine_config_version)
        : listFileAccessProfileEditors()[0]
      const next = profile
        ? definition?.editDraft(profile)
        : definition?.createDraft(hostId, catalog.ssh, profilesOnly ? localConnectionAddress : undefined)
      if (!next) {
        setMutationError(t('hosts.access.file.unsupportedEditor'))
        return
      }
      setFileDraft(next)
      setFileBaseline(next)
    } else {
      const defaultSSH = selectDefaultSSHAccessProfile(catalog.ssh, hostId)
      const source = intent.mode === 'edit'
        ? catalog.remote_desktops.find((profile) => profile.id === intent.profileId)
        : undefined
      if (intent.mode === 'edit' && !source) {
        setMutationError(t('hosts.access.errors.profileMissing'))
        return
      }
      const next = source ? remoteDesktopAccessProfileToDraft(source)
        : intent.mode === 'create' && profilesOnly ? createLocalDesktopDraft(intent, t('hosts.access.desktop.title'))
          : createRemoteDesktopAccessProfileDraft(defaultSSH?.id, intent.mode === 'create' ? intent.protocol : undefined)
      setVNCDraft(next)
      setVNCBaseline(next)
      setVNCPersistedProfile(source ?? null)
    }
    dismissConnectionSetup()
    setView('access')
    setEditor(intent)
  }, [catalogState.catalog, dismissConnectionSetup, hostId, profilesOnly, t])

  const discardProfile = useCallback(() => {
    if (editor?.kind === 'ssh') setSSHDraft(sshBaseline)
    else if (editor?.kind === 'file') setFileDraft(fileBaseline)
    else if (editor?.kind === 'remote_desktop') {
      setVNCDraft(vncBaseline)
      setVNCTargetAuthDraft(createVNCTargetAuthDraft())
    }
    setProfileSubmitted(false)
    setMutationError('')
  }, [editor, fileBaseline, sshBaseline, vncBaseline])

  const applyNavigation = useCallback((navigation: PendingNavigation) => {
    if (navigation.type === 'view') {
      if (navigation.view === 'asset') setEditor(null)
      else dismissConnectionSetup()
      setView(navigation.view)
    } else if (navigation.type === 'editor') {
      applyEditor(navigation.intent)
    } else {
      setEditor(null)
      setVNCTargetAuthDraft(createVNCTargetAuthDraft())
      setVNCPersistedProfile(null)
      setProfileSubmitted(false)
      setMutationError('')
    }
  }, [applyEditor, dismissConnectionSetup])

  const requestNavigation = useCallback((navigation: PendingNavigation) => {
    // 切换主机信息和连接页保留主机草稿；替换连接草稿时仍需确认。
    if (editor && profileDirty) {
      setPendingNavigation(navigation)
      return
    }
    applyNavigation(navigation)
  }, [applyNavigation, editor, profileDirty])

  useEffect(() => {
    if (
      openAccessIntentKey <= 0
      || consumedAccessIntentKeyRef.current === openAccessIntentKey
    ) {
      return
    }
    consumedAccessIntentKeyRef.current = openAccessIntentKey
    requestNavigation({ type: 'view', view: 'access' })
  }, [openAccessIntentKey, requestNavigation])

  const confirmPendingNavigation = useCallback(() => {
    const navigation = pendingNavigation
    if (!navigation) return
    if (editor) discardProfile()
    setPendingNavigation(null)
    applyNavigation(navigation)
  }, [applyNavigation, discardProfile, editor, pendingNavigation])

  const execute = useCallback(async (action: () => Promise<void>) => {
    if (operationBusyRef.current) return false
    operationBusyRef.current = true
    setOperationBusy(true)
    setMutationError('')
    try {
      await action()
      return true
    } catch (error) {
      if (error instanceof TermousApiError && error.status === 409) {
        await reloadCatalog()
      }
      setMutationError(toPublicError(error))
      return false
    } finally {
      operationBusyRef.current = false
      setOperationBusy(false)
    }
  }, [reloadCatalog, toPublicError])

  const acceptPersistedVNCProfile = useCallback((profile: RemoteDesktopAccessProfile) => {
    const savedDraft = remoteDesktopAccessProfileToDraft(profile)
    setVNCDraft(savedDraft)
    setVNCBaseline(savedDraft)
    setVNCPersistedProfile(profile)
    setEditor({ kind: 'remote_desktop', mode: 'edit', profileId: profile.id })
  }, [])

  const saveAsset = useCallback(async () => {
    const catalog = catalogState.catalog
    if (!catalog) return
    setAssetSubmitted(true)
    if (Object.values(assetErrors).some(Boolean)) return
    await execute(async () => {
      const saved = await gateway.updateHostAsset(
        catalog.host.id,
        catalog.host.updated_at,
        normalizeHostAssetInput(assetDraft),
      )
      const next = hostAssetToInput(saved)
      appliedAssetRevisionRef.current = saved.updated_at
      setAssetDraft(next)
      setAssetBaseline(next)
      setAssetSubmitted(false)
      pendingConnectionSetupRef.current = !connectionSetupConsideredRef.current
      await catalogState.reload()
    })
  }, [assetDraft, assetErrors, catalogState, execute, gateway])

  const saveProfile = useCallback(async () => {
    const catalog = catalogState.catalog
    if (!catalog || !editor) return
    setProfileSubmitted(true)
    if (editor.kind === 'ssh') {
      const invalidName = !sshDraft.name.trim() || Array.from(sshDraft.name.trim()).length > 80
      if (invalidName || Object.values(sshErrors).some(Boolean)) return
      await execute(async () => {
        if (editor.mode === 'create') {
          await gateway.createSSHProfile(hostId, normalizeSSHAccessProfileDraft(sshDraft))
        } else {
          const source = catalog.ssh.find((profile) => profile.id === editor.profileId)
          if (!source) throw new Error(t('hosts.access.errors.profileMissing'))
          await gateway.updateSSHProfile(source.id, source.updated_at, normalizeSSHAccessProfileDraft(sshDraft))
        }
        setEditor(null)
        await catalogState.reload()
      })
      return
    }
    if (editor.kind === 'file') {
      if (Object.values(fileErrors).some(Boolean)) return
      await execute(async () => {
        const definition = getFileAccessProfileEditor(fileDraft.engine)
        if (!definition) throw new Error(t('hosts.access.file.unsupportedEditor'))
        const normalized = definition.normalize(fileDraft)
        if (editor.mode === 'create') {
          await gateway.createFileProfile(definition.toCreateInput(normalized))
        } else {
          const source = catalog.files.find((profile) => profile.id === editor.profileId)
          if (!source) throw new Error(t('hosts.access.errors.profileMissing'))
          await gateway.updateFileProfile(source.id, source.updated_at, definition.toPatchInput(normalized))
        }
        setEditor(null)
        await catalogState.reload()
      })
      return
    }
    if (Object.values(vncErrors).some(Boolean) || vncTargetAuthError) return
    await execute(async () => {
      const input = normalizeRemoteDesktopAccessProfileDraft(hostId, vncDraft)
      const metadataDirty = !remoteDesktopAccessProfileDraftsEqual(vncDraft, vncBaseline)
      const existingProfile = editor.mode === 'create'
        ? null
        : vncPersistedProfile
          ?? catalog.remote_desktops.find((profile) => profile.id === editor.profileId)
          ?? null
      if (editor.mode === 'edit' && !existingProfile) {
        throw new Error(t('hosts.access.errors.profileMissing'))
      }
      try {
        const result = await persistVNCProfile({
          input,
          existingProfile,
          metadataDirty,
          targetAuthDraft: vncTargetAuthDraft,
          gateway,
          beforeTargetAuth: async () => { await catalogState.reload() },
        })
        acceptPersistedVNCProfile(result.profile)
      } catch (error) {
        if (!(error instanceof VNCTargetAuthPersistenceError)) throw error
        acceptPersistedVNCProfile(error.profile)
        if (error.cause instanceof TermousApiError && error.cause.status === 409) {
          await catalogState.reload()
        }
        if (error.metadataSaved) {
          throw Object.assign(
            new Error(t(input.protocol === 'rdp' ? 'remoteDesktop.rdp.targetAuth.profileSavedCredentialFailed' : 'remoteDesktop.targetAuth.profileSavedCredentialFailed', {
              error: toPublicError(error.cause),
            })),
            { cause: error },
          )
        }
        throw error.cause
      }
      setVNCTargetAuthDraft(createVNCTargetAuthDraft())
      setEditor(null)
      await catalogState.reload()
    })
  }, [acceptPersistedVNCProfile, catalogState, editor, execute, fileDraft, fileErrors, gateway, hostId, sshDraft, sshErrors, t, toPublicError, vncBaseline, vncDraft, vncErrors, vncPersistedProfile, vncTargetAuthDraft, vncTargetAuthError])

  const setDefaultProfile = useCallback(async (kind: 'ssh' | 'file' | 'remote_desktop', profileId: string) => {
    const catalog = catalogState.catalog
    if (!catalog) return
    await execute(async () => {
      if (kind === 'ssh') {
        const profile = catalog.ssh.find((item) => item.id === profileId)
        if (!profile) throw new Error(t('hosts.access.errors.profileMissing'))
        await gateway.setDefaultSSHProfile(profile.id, profile.updated_at)
      } else if (kind === 'file') {
        const profile = catalog.files.find((item) => item.id === profileId)
        if (!profile) throw new Error(t('hosts.access.errors.profileMissing'))
        await gateway.setDefaultFileProfile(profile.id, profile.updated_at)
      } else {
        const profile = catalog.remote_desktops.find((item) => item.id === profileId)
        if (!profile) throw new Error(t('hosts.access.errors.profileMissing'))
        await gateway.setDefaultRemoteDesktopProfile(profile.id, profile.updated_at)
      }
      await catalogState.reload()
    })
  }, [catalogState, execute, gateway, t])

  const requestDeleteSSH = useCallback(async (profileId: string) => {
    await execute(async () => {
      const references = await gateway.inspectSSHProfileReferences(profileId)
      setDeleteTarget({ kind: 'ssh', profileId, references })
    })
  }, [execute, gateway])

  const requestDeleteFile = useCallback(async (profileId: string) => {
    await execute(async () => {
      const references = await gateway.inspectFileProfileReferences(profileId)
      setDeleteTarget({ kind: 'file', profileId, references })
    })
  }, [execute, gateway])

  const confirmDeleteProfile = useCallback(async () => {
    const target = deleteTarget
    const catalog = catalogState.catalog
    if (!target || !catalog) return
    if (target.kind === 'ssh' && target.references.blocking_total > 0) {
      setDeleteTarget(null)
      return
    }
    if (target.kind === 'file' && target.references.blocking_total > 0) {
      setDeleteTarget(null)
      return
    }
    const deleted = await execute(async () => {
      if (target.kind === 'ssh') {
        const profile = catalog.ssh.find((item) => item.id === target.profileId)
        if (!profile) throw new Error(t('hosts.access.errors.profileMissing'))
        await gateway.deleteSSHProfile(profile.id, profile.updated_at)
      } else if (target.kind === 'file') {
        const profile = catalog.files.find((item) => item.id === target.profileId)
        if (!profile) throw new Error(t('hosts.access.errors.profileMissing'))
        await gateway.deleteFileProfile(profile.id, profile.updated_at)
      } else {
        const profile = catalog.remote_desktops.find((item) => item.id === target.profileId)
        if (!profile) throw new Error(t('hosts.access.errors.profileMissing'))
        await gateway.deleteRemoteDesktopProfile(profile.id, profile.updated_at)
      }
      if (editor && 'profileId' in editor && editor.profileId === target.profileId) setEditor(null)
      await catalogState.reload()
    })
    if (deleted) setDeleteTarget(null)
  }, [catalogState, deleteTarget, editor, execute, gateway, t])

  const profileSaveDisabled = useMemo(() => {
    if (!editor || (!profileDirty && (!profilesOnly || editor.mode === 'edit'))) return true
    if (editor.kind === 'ssh') {
      return !sshDraft.name.trim()
        || Array.from(sshDraft.name.trim()).length > 80
        || Object.values(sshErrors).some(Boolean)
    }
    if (editor.kind === 'file') return !fileEditorDefinition || Object.values(fileErrors).some(Boolean)
    return Object.values(vncErrors).some(Boolean) || Boolean(vncTargetAuthError)
  }, [editor, fileEditorDefinition, fileErrors, profileDirty, profilesOnly, sshDraft.name, sshErrors, vncErrors, vncTargetAuthError])

  return {
    ...catalogState,
    connectionSetupPromptOpen,
    dismissConnectionSetup,
    goToConnectionSetup: () => {
      dismissConnectionSetup()
      requestNavigation({ type: 'view', view: 'access' })
    },
    view,
    assetDraft,
    assetDirty,
    assetValidationVisible,
    assetSubmitted,
    assetErrors,
    editor,
    sshDraft,
    sshErrors,
    fileDraft,
    fileErrors,
    vncDraft,
    vncErrors,
    vncTargetAuthDraft,
    vncTargetAuthError,
    vncHasSavedTargetAuth: Boolean(vncPersistedProfile?.target_auth),
    profileDirty,
    profileValidationVisible,
    profileSubmitted,
    profileSaveDisabled,
    operationBusy,
    mutationError,
    pendingNavigation,
    deleteTarget,
    setAssetDraft,
    setSSHDraft,
    setFileDraft,
    setVNCDraft,
    setVNCTargetAuthDraft,
    setMutationError,
    setDeleteTarget: (target: ProfileDeleteTarget | null) => {
      if (target) setMutationError('')
      setDeleteTarget(target)
    },
    requestView: (next: HostDetailView) => requestNavigation({ type: 'view', view: next }),
    requestEditor: (intent: HostAccessProfileEditorIntent) => requestNavigation({ type: 'editor', intent }),
    requestCloseEditor: () => requestNavigation({ type: 'close-editor' }),
    cancelPendingNavigation: () => setPendingNavigation(null),
    confirmPendingNavigation,
    discardAsset: () => {
      setAssetDraft(assetBaseline)
      setAssetSubmitted(false)
      setMutationError('')
    },
    discardProfile,
    saveAsset,
    saveProfile,
    setDefaultProfile,
    requestDeleteSSH,
    requestDeleteFile,
    confirmDeleteProfile,
  }
}

type CreateDesktopIntent = Extract<HostAccessProfileEditorIntent, { kind: 'remote_desktop'; mode: 'create' }>

function createLocalDesktopDraft(intent: CreateDesktopIntent, name: string): RemoteDesktopAccessProfileDraft {
  const protocol = intent.protocol ?? 'vnc'
  const draft = createLocalDesktopProtocolDraft(protocol, intent.endpoint)
  const alternate = createLocalDesktopProtocolDraft(protocol === 'rdp' ? 'vnc' : 'rdp')
  // 两种协议共用连接名称，各自保留端点与显示设置。
  return { ...draft, name, protocol_memory: alternate.protocol === 'rdp' ? { rdp: alternate } : { vnc: alternate } }
}

function createLocalDesktopProtocolDraft(protocol: RemoteDesktopProtocol, endpoint?: CreateDesktopIntent['endpoint']) {
  const draft = createRemoteDesktopAccessProfileDraft('', protocol)
  const address = endpoint?.address ?? localConnectionAddress
  if (draft.protocol === 'rdp') {
    draft.rdp.target_host = address
    draft.rdp.port = endpoint?.port ?? draft.rdp.port
    draft.rdp.username = endpoint?.username ?? ''
    draft.rdp.domain = endpoint?.domain ?? ''
  } else {
    draft.vnc.target_host = address
    draft.vnc.port = endpoint?.port ?? draft.vnc.port
  }
  return draft
}

function createFileDraft(hostId: string, sshProfiles: Parameters<NonNullable<ReturnType<typeof getFileAccessProfileEditor>>['createDraft']>[1]) {
  const definition = listFileAccessProfileEditors()[0]
  if (!definition) throw new Error('文件访问 Profile 编辑器未注册')
  return definition.createDraft(hostId, sshProfiles)
}

function isStaleOrAppliedAssetRevision(candidate: string, applied: string) {
  if (!applied) return false
  if (candidate === applied) return true
  const candidateTime = Date.parse(candidate)
  const appliedTime = Date.parse(applied)
  return Number.isFinite(candidateTime) && Number.isFinite(appliedTime) && candidateTime < appliedTime
}

function isProfileRevisionNewer(
  candidate: RemoteDesktopAccessProfile,
  current: RemoteDesktopAccessProfile | null,
) {
  if (!current || candidate.id !== current.id) return true
  if (candidate.updated_at === current.updated_at) return false
  const candidateTime = Date.parse(candidate.updated_at)
  const currentTime = Date.parse(current.updated_at)
  return !Number.isFinite(currentTime)
    || (Number.isFinite(candidateTime) && candidateTime > currentTime)
}
