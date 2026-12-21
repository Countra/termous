import { RelatedNotesButton } from '#entities/note'
import { systemClipboardReasonKey } from '#entities/system-clipboard'
import { App as AntdApp, Breadcrumb, Button, Dropdown, Grid, Input, Table, Tooltip } from 'antd'
import type { InputRef, MenuProps, TableColumnsType, TableProps } from 'antd'
import type { TableRef } from 'antd/es/table'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Activity,
  Bookmark,
  Check,
  ChevronRight,
  CheckCircle2,
  Circle,
  CircleDashed,
  Clipboard,
  Copy,
  File,
  Folder,
  FolderDown,
  FolderPlus,
  FolderSearch2,
  Info,
  ListRestart,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  lazy,
  Suspense,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SetStateAction,
  type WheelEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { getTermousBridge } from '#shared/bridge'
import { writeClipboardText } from '#shared/clipboard'
import { confirmDialogStyles, modalSurfaceStyles, ConnectionEmptyState, EmptyState, PanelToggleButton, uiStyles, termousNotificationClassName } from '#shared/ui'
import { usePersistentJsonState } from '#shared/hooks'
import type { TerminalSettings } from '#common/contracts'
import type { Host } from '#entities/host'
import type { HostAsset } from '#entities/host-asset'
import type { FileAccessProfile } from '#entities/file-access-profile'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import { fileOperationCapabilities, transferSpeed } from '#entities/file'
import type { AgentConnectionReferenceProps } from '#entities/agent'
import type { ThemeMode } from '#shared/theme'
import type {
  FileOperationTask,
  FileBookmark,
  FileBookmarkGroup,
  FileBookmarkGroupInput,
  FileBookmarkGroupReorderItem,
  FileBookmarkInput,
  FileBookmarkReorderItem,
  FileSession,
  FileSessionConnectInput,
  FileSessionPhase,
  LocalGrantSource,
  LocalPathMapping,
  LocalPathMappingInput,
  LocalPathMappingReorderItem,
  RemoteFileEntry,
  TransferTask,
} from '#entities/file'
import { captureFileClipboard, isFileClipboardCurrent, readClipboardUpload, useFileSystemClipboard, type FileClipboardStamp, type FileGateway } from '#features/files'
import { TermousApiError } from '#shared/api'
import {
  createUploadWithConflictDecision,
  FilesBottomDrawer,
  RemoteCopyModal,
  TransferQueueDock,
  TransferQueuePanel,
  TransferSummary,
  UploadConflictDialog,
  validateRemoteCopySource,
  type RemoteCopyCreateRequest,
  type RemoteCopyCreateDirectoryRequest,
  type RemoteCopyDirectoryRequest,
  type RemoteCopyOverwriteConfirmation,
  type RemoteCopySourceSnapshot,
  useTransferRuntime,
  useUploadConflictDecision,
} from '#features/transfers'
import {
  advancedRenameSourceLimit,
  buildRemoteFileActionMenu,
  useDirectoryMount,
  DirectorySizeField,
  FileMoveOperationModal,
  FileDeleteOperationModal,
  formatRemoteFilePathsForClipboard,
  isAdvancedRenameSourceSessionCurrent,
  loadAdvancedRenameModal,
  loadRemoteImageViewerModal,
  loadRemoteTextEditorModal,
  RemotePermissionModal,
  RemoteRenameModal,
  runRemoteFileAction,
  snapshotRemoteFileActionSelection,
  useGlobalFileSearchRuntime,
  validateAdvancedRenameSource,
  type AdvancedRenameSourceSnapshot,
  type DirectorySizeResultCache,
  type GlobalFileSearchRevealResult,
  type GlobalFileSearchSource,
  type RemoteFileActionHandlers,
} from '#features/remote-file'
import { formatBytes, formatDate } from '#shared/format'
import {
  joinPath,
  normalizeRemotePath,
  normalizeRemotePosixPath,
  parentPath,
} from '#shared/path'
import { FileBookmarksRail, FileBookmarksSidebar } from '#features/file-bookmarks'
import { FilesSidePanel, type FilesSidePanelMode } from './FilesSidePanel'
import {
  canRecoverFileSession,
  cancelFileSessionRecoveryAttempt,
  fileSessionRecoveryOutcome,
  fileSessionRecoveryRequestMethod,
  findFileSessionRecoveryAttempt,
  isTransferRelatedToFileSession,
  isFileSessionRecoverySupersededError,
  isTerminatedFileSession,
  shouldCreateFileSessionAfterReconnect,
  type FileSessionRecoveryAttempt,
} from '#entities/file'
import type {
  LocalDownloadRequest,
  LocalDownloadTarget,
} from '#features/local-download'
import {
  LocalDownloadConsole,
  LocalDownloadQuickTarget,
  isLocalPathWithin,
  resolveLocalDownloadQuickTarget,
  validateRemoteFileDrag,
  type RemoteFileDragTransaction,
} from '#features/local-download'
import { useFilesWorkspaceRuntime } from '../model/useFilesWorkspaceRuntime'
import { useFilesDirectoryController } from '../model/useFilesDirectoryController'
import {
  isFilesTransferActive,
  useFilesTransferRefresh,
} from '../model/useFilesTransferRefresh'
import { useFileSessionStatusSync } from '../model/useFileSessionStatusSync'
import { useFilesWorkspaceDragController } from './useFilesWorkspaceDragController'
import { FileSessionTabs } from './FileSessionTabs'
import { useShortcutRuntime } from '#entities/shortcuts'
import {
  applyFilesWorkspaceSelection,
  clearFilesWorkspaceSelection,
  createRemoteDirectoryViewState,
  defaultFilesWorkspaceLayoutPreferences,
  filesWorkspaceColumnWidthBounds,
  filesWorkspaceLayoutStorageKey,
  getFilesWorkspaceHistoryTarget,
  getFilesWorkspaceSessionState,
  parseFilesWorkspaceLayoutPreferences,
  resolveFilesWorkspaceSortState,
  setFilesWorkspaceScrollTop,
  setFilesWorkspaceSortState,
  sortFilesWorkspaceEntries,
  type FilesWorkspaceSortKey,
  type RemoteDirectoryViewState,
} from '../model/filesWorkspaceState'
import styles from './FilesWorkspace.module.scss'

const RemoteTextEditorModal = lazy(loadRemoteTextEditorModal)
const RemoteImageViewerModal = lazy(loadRemoteImageViewerModal)
const AdvancedRenameModal = lazy(loadAdvancedRenameModal)

export interface FilesWorkspaceData {
  fileAccessProfiles?: FileAccessProfile[]
  sshAccessProfiles?: SSHAccessProfile[]
  hosts: Host[]
  hostAssets?: HostAsset[]
  localHostId?: string
  fileSessions: FileSession[]
  fileBookmarkGroups: FileBookmarkGroup[]
  fileBookmarks: FileBookmark[]
  localPathMappings: LocalPathMapping[]
  settings: {
    terminal: TerminalSettings
  }
}

export interface FilesWorkspaceBookmarkManagementIntent {
  requestId: number
  fileSessionId: string
}

export interface FilesWorkspaceProps extends AgentConnectionReferenceProps {
  notificationTransferId?: string
  onNotificationTransferHandled?: () => void
  fileGateway: FileGateway
  automaticRemoteRequestsEnabled?: boolean
  getHostIconUrl: (iconId: string) => string
  data: FilesWorkspaceData
  theme: ThemeMode
  activeFileSession: FileSession | null
  closingFileSessionIds: readonly string[]
  bookmarkManagementIntent: FilesWorkspaceBookmarkManagementIntent | null
  onConsumeBookmarkManagementIntent: (requestId: number) => void
  onOpenFileSessionLauncher: () => void
  onConnectFileSession: (input: FileSessionConnectInput) => Promise<FileSession>
  onSelectFileSession: (fileSessionId: string) => void
  onCloseFileSession: (fileSessionId: string) => Promise<boolean>
  onRestartFileSession: (session: FileSession, initialPath: string) => Promise<FileSession | null>
  onReconnectFileSession: (fileSessionId: string) => Promise<FileSession>
  onUpdateFileSession: (fileSession: FileSession) => void
  onCreateFileBookmark: (input: FileBookmarkInput) => Promise<FileBookmark>
  onUpdateFileBookmark: (id: string, input: FileBookmarkInput) => Promise<FileBookmark>
  onDeleteFileBookmark: (id: string) => Promise<void>
  onReorderFileBookmarks: (items: FileBookmarkReorderItem[]) => Promise<FileBookmark[]>
  onCreateFileBookmarkGroup: (input: FileBookmarkGroupInput) => Promise<FileBookmarkGroup>
  onUpdateFileBookmarkGroup: (id: string, input: FileBookmarkGroupInput) => Promise<FileBookmarkGroup>
  onDeleteFileBookmarkGroup: (id: string) => Promise<void>
  onReorderFileBookmarkGroups: (items: FileBookmarkGroupReorderItem[]) => Promise<FileBookmarkGroup[]>
  onCreateLocalPathMapping: (input: LocalPathMappingInput) => Promise<LocalPathMapping>
  onUpdateLocalPathMapping: (id: string, input: LocalPathMappingInput) => Promise<LocalPathMapping>
  onDeleteLocalPathMapping: (id: string) => Promise<void>
  onReorderLocalPathMappings: (items: LocalPathMappingReorderItem[]) => Promise<LocalPathMapping[]>
}

interface RemoteClipboard {
  systemStamp: FileClipboardStamp
  mode: 'copy' | 'cut'
  fileSessionId: string
  hostId: string
  connectionGeneration: number
  paths: string[]
}

function matchesRemoteClipboard(
  current: RemoteClipboard | null,
  expected: RemoteClipboard | null,
) {
  return current !== null && current === expected
}

type LocalDownloadDropSource = 'console' | 'quick-target'

interface FileContextMenuState {
  fileSessionId: string
  entry?: RemoteFileEntry
  directory?: string
  x: number
  y: number
}

interface SessionBoundRemoteEntry {
  fileSessionId: string
  entry: RemoteFileEntry
}

interface SessionBoundRemotePath {
  fileSessionId: string
  path: string
}

interface DownloadDestinationRequest {
  fileSessionId: string
  hostId: string
  connectionGeneration: number
  paths: string[]
}

type FileColumnKey = 'name' | 'size' | 'modified' | 'permissions'
type FileColumnWidths = Record<FileColumnKey, number>

interface ResizableFileHeaderCellProps extends HTMLAttributes<HTMLTableCellElement> {
  resizeKey?: FileColumnKey
  resizeLabel?: string
  resizeValue?: number
  resizeMinimum?: number
  resizeMaximum?: number
  onResizeStart?: (key: FileColumnKey, event: MouseEvent<HTMLSpanElement>) => void
  onResizeKeyDown?: (key: FileColumnKey, event: KeyboardEvent<HTMLSpanElement>) => void
}

type FilesAuxiliarySurface = 'none' | 'local' | 'transfers'
type FilesSidePanelState = FilesSidePanelMode | 'none'
type TransferScope = 'session' | 'all'

const fileSessionPhaseOrder: FileSessionPhase[] = [
  'queued',
  'resolving_auth',
  'dialing',
  'host_key_checking',
  'sftp_handshake',
  'ready',
]

const waitingTrustFileSessionPhaseOrder: FileSessionPhase[] = [
  'queued',
  'resolving_auth',
  'dialing',
  'host_key_checking',
  'waiting_host_trust',
  'sftp_handshake',
  'ready',
]

const minFileColumnWidths: FileColumnWidths = {
  name: filesWorkspaceColumnWidthBounds.name.min,
  size: filesWorkspaceColumnWidthBounds.size.min,
  modified: filesWorkspaceColumnWidthBounds.modifiedAt.min,
  permissions: filesWorkspaceColumnWidthBounds.permissions.min,
}

const maxFileColumnWidths: FileColumnWidths = {
  name: filesWorkspaceColumnWidthBounds.name.max,
  size: filesWorkspaceColumnWidthBounds.size.max,
  modified: filesWorkspaceColumnWidthBounds.modifiedAt.max,
  permissions: filesWorkspaceColumnWidthBounds.permissions.max,
}

const filesWorkspaceVirtualThreshold = 200

const renderFilesRowMenu = (content: ReactNode) => (
  <div data-files-row-menu>{content}</div>
)

const remotePathDisplayName = (path: string) => {
  const normalized = normalizeRemotePath(path)
  if (normalized === '/') {
    return '/'
  }
  const parts = normalized.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? normalized
}

const previewableImageExtensionPattern = /\.(png|jpe?g|gif|webp|bmp|svg)$/i

function isPreviewableImageEntry(entry: RemoteFileEntry) {
  return entry.kind === 'file' && previewableImageExtensionPattern.test(entry.name || entry.path)
}

function resolveStateAction<T>(action: SetStateAction<T>, current: T) {
  return typeof action === 'function'
    ? (action as (previous: T) => T)(current)
    : action
}

export function FilesWorkspace(props: FilesWorkspaceProps) {
  return <FilesWorkspaceContent {...props} />
}

function FilesWorkspaceContent({
  notificationTransferId,
  onNotificationTransferHandled,
  fileGateway,
  automaticRemoteRequestsEnabled = true,
  getHostIconUrl,
  data,
  theme,
  activeFileSession,
  closingFileSessionIds,
  bookmarkManagementIntent,
  onConsumeBookmarkManagementIntent,
  onOpenFileSessionLauncher,
  onConnectFileSession,
  onSelectFileSession,
  onCloseFileSession,
  onRestartFileSession,
  onReconnectFileSession,
  onUpdateFileSession,
  onCreateFileBookmark,
  onUpdateFileBookmark,
  onDeleteFileBookmark,
  onReorderFileBookmarks,
  onCreateFileBookmarkGroup,
  onUpdateFileBookmarkGroup,
  onDeleteFileBookmarkGroup,
  onReorderFileBookmarkGroups,
  onCreateLocalPathMapping,
  onUpdateLocalPathMapping,
  onDeleteLocalPathMapping,
  onReorderLocalPathMappings,
  getAgentConnectionReferenceSnapshot,
  onReferenceAgentConnection,
}: FilesWorkspaceProps) {
  const { t } = useTranslation()
  const api = fileGateway
  const { runtime: shortcutRuntime } = useShortcutRuntime()
  const filesShortcutInstanceId = useId()
  const filesShortcutContextId = `files.page:${filesShortcutInstanceId}`
  const globalFileSearchOwnerId = `${filesShortcutContextId}:global-search`
  const globalFileSearchRuntime = useGlobalFileSearchRuntime()
  const { modal, notification } = AntdApp.useApp()
  const screens = Grid.useBreakpoint()
  const filesPageRef = useRef<HTMLElement>(null)
  const filesTableShellRef = useRef<HTMLDivElement>(null)
  const fileTableRef = useRef<TableRef>(null)
  const localDownloadOperationSourcesRef = useRef(new Set<LocalDownloadDropSource>())
  const localDownloadTaskRef = useRef<{ key: string; promise: Promise<boolean> } | null>(null)
  const clearDragDropTargetsRef = useRef<() => void>(() => undefined)
  const lastActiveFileSessionRef = useRef<{
    id: string
    connectionGeneration: number
  } | null>(null)
  const pendingSearchRevealRef = useRef<{
    attemptId: number
    fileSessionId: string
    connectionGeneration: number
    path: string
  } | null>(null)
  const searchRevealSequenceRef = useRef(0)
  const fileSessionRecoveryAttemptsRef = useRef(new Map<string, FileSessionRecoveryAttempt>())
  const fileSessionsRef = useRef(data.fileSessions)
  const localPathMappingsRef = useRef(data.localPathMappings)
  const fileResizeCleanupRef = useRef<(() => void) | null>(null)
  const breadcrumbViewportRef = useRef<HTMLDivElement>(null)
  const breadcrumbPinnedToEndRef = useRef(true)
  const pathInputRef = useRef<InputRef>(null)
  const bookmarkRailToggleRef = useRef<HTMLButtonElement>(null)
  const consumedBookmarkManagementIntentRef = useRef<number | null>(null)
  const bookmarkMutationPendingRef = useRef(false)
  const localConsoleToggleRef = useRef<HTMLButtonElement>(null)
  const inspectorToggleRef = useRef<HTMLButtonElement>(null)
  const sidePanelRef = useRef<HTMLElement>(null)
  const sidePanelModeRef = useRef<FilesSidePanelState>('none')
  const transferToggleRef = useRef<HTMLButtonElement>(null)
  const lastTransferTriggerRef = useRef<HTMLButtonElement | null>(null)
  const pendingPanelFocusRestoreRef = useRef<'local' | 'inspector' | 'transfers' | null>(null)
  const {
    states: workspaceStates,
    directorySizeCache,
    pendingTransferOperations,
    pendingTransferActionIds,
    updateSession: updateWorkspaceSession,
    updateExistingSession: updateExistingWorkspaceSession,
    adoptSession: adoptWorkspaceSession,
    retainSessions: retainWorkspaceSessions,
    startPendingTransferOperation,
    updatePendingTransferOperation,
    removePendingTransferOperation,
    beginPendingTransferAction,
    endPendingTransferAction,
    trackUploadRefreshTask: trackWorkspaceUploadRefreshTask,
    hasUploadRefreshTask,
    consumeUploadRefreshTask,
    pruneUploadRefreshTasks,
    markDirectoryDirty,
    clearDirectoryDirty,
    isDirectoryDirty,
  } = useFilesWorkspaceRuntime()
  const workspaceStatesRef = useRef(workspaceStates)
  workspaceStatesRef.current = workspaceStates
  const [pathInput, setPathInput] = useState('/')
  const [editingPath, setEditingPath] = useState(false)
  const [breadcrumbScrollState, setBreadcrumbScrollState] = useState({
    canScrollLeft: false,
    canScrollRight: false,
  })
  const [fileContextMenu, setFileContextMenu] = useState<FileContextMenuState | null>(null)
  const [remoteCopySource, setRemoteCopySource] = useState<RemoteCopySourceSnapshot | null>(null)
  const [advancedRenameSource, setAdvancedRenameSource] = useState<AdvancedRenameSourceSnapshot | null>(null)
  const [localDownloadOperationActive, setLocalDownloadOperationActive] = useState(false)
  const [remoteClipboard, setRemoteClipboard] = useState<RemoteClipboard | null>(null)
  const systemClipboard = useFileSystemClipboard(() => setRemoteClipboard(null))
  const pastePendingRef = useRef(false)
  const [pastePending, setPastePending] = useState(false)
  const [moveOperation, setMoveOperation] = useState<{ task: FileOperationTask; clipboard: RemoteClipboard | null; rename?: { sourcePath: string; targetPath: string } } | null>(null)
  const [deleteSource, setDeleteSource] = useState<{ fileSessionId: string; generation: number; paths: string[] } | null>(null)
  const [permissionTarget, setPermissionTarget] = useState<SessionBoundRemoteEntry | null>(null)
  const [renameTarget, setRenameTarget] = useState<(SessionBoundRemoteEntry & { connectionGeneration: number }) | null>(null)
  const [textEditorTarget, setTextEditorTarget] = useState<SessionBoundRemotePath | null>(null)
  const [imageViewerTarget, setImageViewerTarget] = useState<SessionBoundRemotePath | null>(null)

  const updateLocalDownloadOperationSource = useCallback((
    source: LocalDownloadDropSource,
    active: boolean,
  ) => {
    const sources = localDownloadOperationSourcesRef.current
    if (active) {
      if (sources.size > 0 && !sources.has(source)) {
        return false
      }
      sources.add(source)
    } else {
      sources.delete(source)
    }
    setLocalDownloadOperationActive(sources.size > 0)
    return true
  }, [])
  const handleLocalConsoleOperationActiveChange = useCallback(
    (active: boolean) => updateLocalDownloadOperationSource('console', active),
    [updateLocalDownloadOperationSource],
  )
  const handleLocalQuickTargetOperationActiveChange = useCallback(
    (active: boolean) => updateLocalDownloadOperationSource('quick-target', active),
    [updateLocalDownloadOperationSource],
  )
  const [downloadDestinationRequest, setDownloadDestinationRequest] = useState<DownloadDestinationRequest | null>(null)
  const [localDownloadTarget, setLocalDownloadTarget] = useState<LocalDownloadTarget | null>(null)
  const effectiveLocalDownloadTarget = useMemo(
    () => resolveLocalDownloadQuickTarget(data.localPathMappings, localDownloadTarget),
    [data.localPathMappings, localDownloadTarget],
  )
  const [permissionSaving, setPermissionSaving] = useState(false)
  const [fileSessionRecoveryAttempts, setFileSessionRecoveryAttempts] = useState<ReadonlyMap<
    string,
    FileSessionRecoveryAttempt
  >>(() => new Map())
  const [auxiliarySurface, setAuxiliarySurface] = useState<FilesAuxiliarySurface>('none')
  const [bookmarkMutationPending, setBookmarkMutationPending] = useState(false)
  const [sidePanelMode, setSidePanelMode] = useState<FilesSidePanelState>('none')
  const [transferScope, setTransferScope] = useState<TransferScope>('session')
  const [tableViewportHeight, setTableViewportHeight] = useState(0)
  sidePanelModeRef.current = sidePanelMode
  const bookmarksExpanded = sidePanelMode === 'bookmarks'
  const inspectorOpen = sidePanelMode === 'details'
  const localConsoleOpen = auxiliarySurface === 'local'
  const transfersOpen = auxiliarySurface === 'transfers'
  useEffect(() => {
    if (!notificationTransferId) return
    setTransferScope('all')
    setAuxiliarySurface('transfers')
  }, [notificationTransferId])
  const updateSidePanelMode = useCallback((mode: FilesSidePanelState) => {
    sidePanelModeRef.current = mode
    setSidePanelMode(mode)
  }, [])
  const closeLocalConsole = useCallback(() => {
    pendingPanelFocusRestoreRef.current = 'local'
    setAuxiliarySurface('none')
  }, [])
  const closeBookmarksWorkbench = useCallback((
    reason: 'dismiss' | 'navigation' | 'pointer' = 'dismiss',
  ) => {
    const panel = reason === 'pointer'
      ? document.getElementById('files-bookmarks-workbench')
      : null
    if (sidePanelModeRef.current !== 'bookmarks') {
      return
    }
    updateSidePanelMode('none')
    window.requestAnimationFrame(() => {
      if (sidePanelModeRef.current !== 'none') {
        return
      }
      if (reason === 'navigation') {
        filesTableShellRef.current?.focus()
      } else if (reason === 'pointer') {
        const active = document.activeElement
        if (!active || active === document.body || panel?.contains(active)) {
          filesTableShellRef.current?.focus()
        }
      } else {
        bookmarkRailToggleRef.current?.focus()
      }
    })
  }, [updateSidePanelMode])
  const openBookmarksWorkbench = useCallback(() => {
    if (localDownloadOperationSourcesRef.current.size > 0) {
      return
    }
    setAuxiliarySurface('none')
    updateSidePanelMode('bookmarks')
  }, [updateSidePanelMode])
  const openLocalConsole = useCallback(() => {
    if (localDownloadOperationSourcesRef.current.size > 0) {
      return
    }
    setAuxiliarySurface('local')
    if (
      sidePanelModeRef.current === 'bookmarks'
      || window.innerWidth < 1280
    ) {
      updateSidePanelMode('none')
    }
  }, [updateSidePanelMode])
  const closeInspector = useCallback(() => {
    if (sidePanelModeRef.current !== 'details') {
      return
    }
    pendingPanelFocusRestoreRef.current = 'inspector'
    updateSidePanelMode('none')
  }, [updateSidePanelMode])
  const openInspector = useCallback(() => {
    if (
      window.innerWidth < 1280
      && auxiliarySurface !== 'none'
      && localDownloadOperationSourcesRef.current.size > 0
    ) {
      return
    }
    updateSidePanelMode('details')
    if (window.innerWidth < 1280 && auxiliarySurface !== 'none') {
      setAuxiliarySurface('none')
    }
  }, [auxiliarySurface, updateSidePanelMode])
  const closeTransfers = useCallback(() => {
    pendingPanelFocusRestoreRef.current = 'transfers'
    setAuxiliarySurface('none')
  }, [])
  const openSessionTransfers = useCallback(() => {
    if (localDownloadOperationSourcesRef.current.size > 0) {
      return
    }
    setTransferScope('session')
    setAuxiliarySurface('transfers')
    if (
      sidePanelModeRef.current === 'bookmarks'
      || window.innerWidth < 1280
    ) {
      updateSidePanelMode('none')
    }
  }, [updateSidePanelMode])

  useEffect(() => {
    const target = pendingPanelFocusRestoreRef.current
    if (
      !target
      || (target === 'local' && localConsoleOpen)
      || (target === 'inspector' && inspectorOpen)
      || (target === 'transfers' && transfersOpen)
    ) {
      return
    }
    pendingPanelFocusRestoreRef.current = null
    window.requestAnimationFrame(() => {
      if (target === 'local') {
        localConsoleToggleRef.current?.focus()
      } else if (target === 'inspector') {
        inspectorToggleRef.current?.focus()
      } else {
        (lastTransferTriggerRef.current ?? transferToggleRef.current)?.focus()
      }
    })
  }, [inspectorOpen, localConsoleOpen, transfersOpen])
  const [layoutPreferences, setLayoutPreferences] = usePersistentJsonState(
    filesWorkspaceLayoutStorageKey,
    defaultFilesWorkspaceLayoutPreferences,
    (value) => parseFilesWorkspaceLayoutPreferences(JSON.stringify(value)),
  )
  const bookmarkRailExpanded = layoutPreferences.bookmarkRailExpanded
  const toggleBookmarkRail = useCallback(() => {
    const expanded = !bookmarkRailExpanded
    setLayoutPreferences((current) => ({
      ...current,
      bookmarkRailExpanded: expanded,
    }))
    if (!expanded && sidePanelModeRef.current === 'bookmarks') {
      updateSidePanelMode('none')
    }
  }, [bookmarkRailExpanded, setLayoutPreferences, updateSidePanelMode])
  useEffect(() => {
    if (
      !bookmarkManagementIntent
      || activeFileSession?.id !== bookmarkManagementIntent.fileSessionId
      || consumedBookmarkManagementIntentRef.current === bookmarkManagementIntent.requestId
    ) {
      return
    }
    consumedBookmarkManagementIntentRef.current = bookmarkManagementIntent.requestId
    setAuxiliarySurface('none')
    updateSidePanelMode('bookmarks')
    setLayoutPreferences((current) => (
      current.bookmarkRailExpanded
        ? current
        : { ...current, bookmarkRailExpanded: true }
    ))
    onConsumeBookmarkManagementIntent(bookmarkManagementIntent.requestId)
  }, [
    activeFileSession?.id,
    bookmarkManagementIntent,
    onConsumeBookmarkManagementIntent,
    setLayoutPreferences,
    updateSidePanelMode,
  ])
  const fileColumnWidths = useMemo<FileColumnWidths>(() => ({
    name: layoutPreferences.columnWidths.name,
    size: layoutPreferences.columnWidths.size,
    modified: layoutPreferences.columnWidths.modifiedAt,
    permissions: layoutPreferences.columnWidths.permissions,
  }), [layoutPreferences.columnWidths])
  const setFileColumnWidths = useCallback((action: SetStateAction<FileColumnWidths>) => {
    setLayoutPreferences((current) => {
      const previous: FileColumnWidths = {
        name: current.columnWidths.name,
        size: current.columnWidths.size,
        modified: current.columnWidths.modifiedAt,
        permissions: current.columnWidths.permissions,
      }
      const next = resolveStateAction(action, previous)
      return {
        ...current,
        columnWidths: {
          name: next.name,
          size: next.size,
          modifiedAt: next.modified,
          permissions: next.permissions,
        },
      }
    })
  }, [setLayoutPreferences])
  const runBookmarkMutation = useCallback(async <T,>(operation: () => Promise<T>) => {
    if (bookmarkMutationPendingRef.current) {
      throw new Error(t('files.bookmarkMutationBusy'))
    }
    bookmarkMutationPendingRef.current = true
    setBookmarkMutationPending(true)
    try {
      return await operation()
    } finally {
      bookmarkMutationPendingRef.current = false
      setBookmarkMutationPending(false)
    }
  }, [t])
  const createFileBookmark = useCallback(
    (input: FileBookmarkInput) => runBookmarkMutation(() => onCreateFileBookmark(input)),
    [onCreateFileBookmark, runBookmarkMutation],
  )
  const updateFileBookmark = useCallback(
    (id: string, input: FileBookmarkInput) => (
      runBookmarkMutation(() => onUpdateFileBookmark(id, input))
    ),
    [onUpdateFileBookmark, runBookmarkMutation],
  )
  const deleteFileBookmark = useCallback(
    (id: string) => runBookmarkMutation(() => onDeleteFileBookmark(id)),
    [onDeleteFileBookmark, runBookmarkMutation],
  )
  const reorderFileBookmarks = useCallback(
    (items: FileBookmarkReorderItem[]) => (
      runBookmarkMutation(() => onReorderFileBookmarks(items))
    ),
    [onReorderFileBookmarks, runBookmarkMutation],
  )
  const createFileBookmarkGroup = useCallback(
    (input: FileBookmarkGroupInput) => (
      runBookmarkMutation(() => onCreateFileBookmarkGroup(input))
    ),
    [onCreateFileBookmarkGroup, runBookmarkMutation],
  )
  const updateFileBookmarkGroup = useCallback(
    (id: string, input: FileBookmarkGroupInput) => (
      runBookmarkMutation(() => onUpdateFileBookmarkGroup(id, input))
    ),
    [onUpdateFileBookmarkGroup, runBookmarkMutation],
  )
  const deleteFileBookmarkGroup = useCallback(
    (id: string) => runBookmarkMutation(() => onDeleteFileBookmarkGroup(id)),
    [onDeleteFileBookmarkGroup, runBookmarkMutation],
  )
  const reorderFileBookmarkGroups = useCallback(
    (items: FileBookmarkGroupReorderItem[]) => (
      runBookmarkMutation(() => onReorderFileBookmarkGroups(items))
    ),
    [onReorderFileBookmarkGroups, runBookmarkMutation],
  )
  const {
    transfers,
    connected: transferEventsConnected,
    remoteCopyRefreshVersion,
    refresh: refreshTransfers,
    upsertTransfer,
    removeTransfer,
    consumeRemoteCopyRefreshEvents,
  } = useTransferRuntime()
  const consumeFilesRemoteCopyRefreshEvents = useCallback(
    () => consumeRemoteCopyRefreshEvents('files-workspace'),
    [consumeRemoteCopyRefreshEvents],
  )
  const listRemoteCopyDirectories = useCallback(({
    fileSessionId,
    path,
    rememberPath,
    signal,
  }: RemoteCopyDirectoryRequest) => (
    api.listFileSessionFiles(fileSessionId, path, { rememberPath, signal })
  ), [api])
  const createRemoteCopyDirectory = useCallback(({
    fileSessionId,
    path,
  }: RemoteCopyCreateDirectoryRequest) => (
    api.mkdirFileSessionFile(fileSessionId, path)
  ), [api])
  const createRemoteCopyTransfer = useCallback((request: RemoteCopyCreateRequest) => api.createRemoteCopyTransfer({
    source_file_session_id: request.sourceFileSessionId,
    source_connection_generation: request.sourceConnectionGeneration,
    target_file_session_id: request.targetFileSessionId,
    target_connection_generation: request.targetConnectionGeneration,
    source_paths: request.sourcePaths,
    target_dir: request.targetDir,
    target_dir_mode: request.targetDirMode,
    overwrite_policy: request.overwritePolicy,
  }), [api])
  const confirmRemoteCopyOverwrite = useCallback((
    confirmation: RemoteCopyOverwriteConfirmation,
  ) => new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (confirmed: boolean) => {
      if (!settled) {
        settled = true
        resolve(confirmed)
      }
    }
    modal.confirm({
      title: t('files.remoteCopy.overwriteConfirmTitle'),
      content: t(confirmation.mode === 'batch'
        ? 'files.remoteCopy.overwriteConfirmBatchDescription'
        : 'files.remoteCopy.overwriteConfirmDescription', {
        count: confirmation.sourceCount,
        ...(confirmation.mode === 'single'
          ? { host: confirmation.targetHostName }
          : { targets: confirmation.targetCount }),
        path: confirmation.targetPath,
      }),
      okText: t('files.remoteCopy.overwriteConfirmAction'),
      cancelText: t('app.cancel'),
      okButtonProps: { danger: true },
      className: `${confirmDialogStyles.modal} confirm-modal`,
      rootClassName: `${confirmDialogStyles['modal-root']} ${modalSurfaceStyles.root} termous-modal-root`,
      onOk: () => finish(true),
      onCancel: () => finish(false),
      afterClose: () => finish(false),
    })
  }), [modal, t])
  const handleRemoteCopyCreated = useCallback((tasks: TransferTask[]) => {
    for (const task of tasks) {
      if (task.target_file_session_id) {
        trackWorkspaceUploadRefreshTask(task.id, {
          fileSessionId: task.target_file_session_id,
          targetPath: normalizeRemotePath(task.target_path || '/'),
        })
      }
      upsertTransfer(task)
    }
    lastTransferTriggerRef.current = transferToggleRef.current
    openSessionTransfers()
    notification.success({
      title: t('files.transferCreated'),
      duration: 3,
      role: 'status',
      className: termousNotificationClassName,
    })
  }, [notification, openSessionTransfers, t, trackWorkspaceUploadRefreshTask, upsertTransfer])
  const uploadConflictDecision = useUploadConflictDecision()
  const cancelPendingUploadConflict = uploadConflictDecision.cancelPending
  const failPendingTransferOperation = useCallback((id: string, description: string) => {
    updatePendingTransferOperation(id, { status: 'error', description, indeterminate: false })
  }, [updatePendingTransferOperation])
  const activeFileSessionHost = activeFileSession?.host_id ? data.hosts.find((host) => host.id === activeFileSession.host_id) : undefined
  const activeFileSessionHostName = data.hostAssets?.find((host) => host.id === activeFileSession?.host_id)?.name ?? activeFileSessionHost?.name
  const transferHostNames = useMemo(
    () => Object.fromEntries([...data.hosts, ...(data.hostAssets ?? [])].map((host) => [host.id, host.name])),
    [data.hosts, data.hostAssets],
  )
  const activeFileSessionId = activeFileSession?.id ?? ''
  const activeFileSessionIdRef = useRef(activeFileSessionId)
  activeFileSessionIdRef.current = activeFileSessionId
  useEffect(() => {
    cancelPendingUploadConflict()
  }, [
    activeFileSession?.connection_generation,
    activeFileSession?.status,
    activeFileSessionId,
    cancelPendingUploadConflict,
  ])
  const activeFileSessionInitialPath = normalizeRemotePath(activeFileSession?.current_path || '/')
  const workspaceViewState = useMemo(
    () => activeFileSessionId
      ? getFilesWorkspaceSessionState(
          workspaceStates,
          activeFileSessionId,
          activeFileSessionInitialPath,
        )
      : createRemoteDirectoryViewState('/'),
    [activeFileSessionId, activeFileSessionInitialPath, workspaceStates],
  )
  const workspaceScrollTopRef = useRef(workspaceViewState.scrollTop)
  workspaceScrollTopRef.current = workspaceViewState.scrollTop
  const currentPath = workspaceViewState.committedPath
  const displayedPath = workspaceViewState.pendingPath ?? currentPath
  const entries = useMemo(
    () => sortFilesWorkspaceEntries(
      workspaceViewState.listing?.entries ?? [],
      workspaceViewState.sortState,
    ),
    [workspaceViewState.listing, workspaceViewState.sortState],
  )
  const selectedPaths = workspaceViewState.selectedPaths
  const activeEntry = useMemo(
    () => entries.find((entry) => entry.path === workspaceViewState.focusedPath) ?? null,
    [entries, workspaceViewState.focusedPath],
  )
  const directoryRequestLoading = workspaceViewState.directoryStatus === 'initial_loading'
    || workspaceViewState.directoryStatus === 'navigating'
    || workspaceViewState.directoryStatus === 'refreshing'
  const updateActiveWorkspaceView = useCallback((
    updater: (current: RemoteDirectoryViewState) => RemoteDirectoryViewState,
  ) => {
    if (!activeFileSessionId) {
      return
    }
    updateWorkspaceSession(
      activeFileSessionId,
      activeFileSessionInitialPath,
      updater,
    )
  }, [activeFileSessionId, activeFileSessionInitialPath, updateWorkspaceSession])
  const setSelectedPaths = useCallback((action: SetStateAction<string[]>) => {
    updateActiveWorkspaceView((current) => {
      const selected = resolveStateAction(action, current.selectedPaths)
      return {
        ...current,
        selectedPaths: selected,
        anchorPath: selected[selected.length - 1] ?? null,
      }
    })
  }, [updateActiveWorkspaceView])
  const setActiveEntry = useCallback((entry: RemoteFileEntry | null) => {
    updateActiveWorkspaceView((current) => ({
      ...current,
      focusedPath: entry?.path ?? null,
    }))
  }, [updateActiveWorkspaceView])
  const activeFileSessionRecovery = useMemo(
    () => activeFileSessionId
      ? findFileSessionRecoveryAttempt(
          fileSessionRecoveryAttempts,
          activeFileSessionId,
        )
      : undefined,
    [activeFileSessionId, fileSessionRecoveryAttempts],
  )
  const activeFileSessionHasCachedDirectory = Boolean(workspaceViewState.listing)
  const closingFileSessionIdSet = useMemo(() => new Set(closingFileSessionIds), [closingFileSessionIds])
  const closingFileSessionIdsRef = useRef(closingFileSessionIdSet)
  closingFileSessionIdsRef.current = closingFileSessionIdSet
  const activeFileSessionClosing = Boolean(activeFileSessionId && closingFileSessionIdSet.has(activeFileSessionId))
  const fileSessionConnected = activeFileSession?.status === 'connected' && !activeFileSessionClosing
  const handleInvalidDirectoryPath = useCallback(() => {
    notification.warning({
      message: t('workbench.files.invalidPath'),
      duration: 3,
      role: 'alert',
      className: termousNotificationClassName,
    })
  }, [notification, t])
  const handleDirectoryReadFailed = useCallback((description: string) => {
    notification.error({
      message: t('files.directoryReadFailed'),
      description,
      duration: 5,
      role: 'alert',
      className: termousNotificationClassName,
    })
  }, [notification, t])
  const handleActiveDirectoryCommitted = useCallback(() => {
    clearDragDropTargetsRef.current()
  }, [])
  const { loadDirectory } = useFilesDirectoryController({
    gateway: api,
    automaticDirectoryLoadEnabled: automaticRemoteRequestsEnabled,
    activeFileSession,
    activeFileSessionId,
    activeFileSessionClosing,
    activeFileSessionRecovering: Boolean(activeFileSessionRecovery),
    fileSessions: data.fileSessions,
    closingFileSessionIds: closingFileSessionIdSet,
    fileSessionsRef,
    workspaceStatesRef,
    activeFileSessionIdRef,
    closingFileSessionIdsRef,
    updateSession: updateWorkspaceSession,
    updateExistingSession: updateExistingWorkspaceSession,
    updateActiveSession: updateActiveWorkspaceView,
    clearDirectoryDirty,
    isDirectoryDirty,
    unknownErrorMessage: t('app.error'),
    onInvalidPath: handleInvalidDirectoryPath,
    onDirectoryReadFailed: handleDirectoryReadFailed,
    onActiveDirectoryCommitted: handleActiveDirectoryCommitted,
  })
  const activeFileSessionHostId = activeFileSession?.host_id ?? ''
  const activeFileSessionConnectionGeneration = activeFileSession?.connection_generation ?? 0
  const fileListingCurrent = (
    workspaceViewState.listing !== null
    && workspaceViewState.listingConnectionGeneration
      === activeFileSessionConnectionGeneration
  )
  const fileActionsEnabled = fileSessionConnected && fileListingCurrent
  const operationCapabilities = fileOperationCapabilities(activeFileSession)
  const selectedPathsKey = [...selectedPaths].sort().join('\u0000')
  const stableSelectedPaths = useMemo(
    () => selectedPathsKey ? selectedPathsKey.split('\u0000') : [],
    [selectedPathsKey],
  )
  const localDownloadSession = useMemo(() => activeFileSessionId ? {
    connected: fileActionsEnabled,
    fileSessionId: activeFileSessionId,
    hostId: activeFileSessionHostId,
    connectionGeneration: activeFileSessionConnectionGeneration,
  } : null, [
    activeFileSessionConnectionGeneration,
    activeFileSessionHostId,
    activeFileSessionId,
    fileActionsEnabled,
  ])
  const localDownloadSelection = useMemo<LocalDownloadRequest['selection'] | null>(() => {
    if (downloadDestinationRequest) {
      return {
        fileSessionId: downloadDestinationRequest.fileSessionId,
        hostId: downloadDestinationRequest.hostId,
        connectionGeneration: downloadDestinationRequest.connectionGeneration,
        paths: downloadDestinationRequest.paths,
      }
    }
    if (!activeFileSessionId || stableSelectedPaths.length === 0) {
      return null
    }
    return {
      fileSessionId: activeFileSessionId,
      hostId: activeFileSessionHostId,
      connectionGeneration: activeFileSessionConnectionGeneration,
      paths: stableSelectedPaths,
    }
  }, [
    activeFileSessionConnectionGeneration,
    activeFileSessionHostId,
    activeFileSessionId,
    downloadDestinationRequest,
    stableSelectedPaths,
  ])
  const initialDirectoryLoading = fileSessionConnected
    && workspaceViewState.listing === null
    && workspaceViewState.directoryStatus === 'idle'
    && !workspaceViewState.error
  const loading = directoryRequestLoading || initialDirectoryLoading
  fileSessionsRef.current = data.fileSessions
  localPathMappingsRef.current = data.localPathMappings
  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedPaths.includes(entry.path)),
    [entries, selectedPaths],
  )
  const showPermissionMetadata = operationCapabilities.permissions
    || entries.some((entry) => entry.permissions || entry.permission_octal)
  const fileTableScrollWidth = useMemo(
    () => (
      78
      + fileColumnWidths.name
      + (screens.md ? fileColumnWidths.size : 0)
      + (screens.lg ? fileColumnWidths.modified : 0)
      + (screens.xl && showPermissionMetadata ? fileColumnWidths.permissions : 0)
    ),
    [fileColumnWidths, screens.lg, screens.md, screens.xl, showPermissionMetadata],
  )
  useEffect(
    () => () => {
      fileResizeCleanupRef.current?.()
      fileResizeCleanupRef.current = null
    },
    [],
  )

  const retryDirectoryRequest = useCallback(() => {
    const failedRequest = workspaceViewState.failedRequest
    if (failedRequest) {
      void loadDirectory(failedRequest.path, {
        kind: failedRequest.kind,
        historyMode: failedRequest.historyMode,
        historyIndex: failedRequest.historyIndex ?? undefined,
      })
      return
    }
    void loadDirectory(currentPath, { kind: 'refresh' })
  }, [currentPath, loadDirectory, workspaceViewState.failedRequest])

  const loadBookmarkDirectory = useCallback(
    (path: string) => loadDirectory(path, {
      quiet: true,
      onError: (description) => {
        notification.error({
          title: t('files.bookmarkNavigationFailed'),
          description,
          duration: 4,
          role: 'alert',
          className: termousNotificationClassName,
        })
      },
    }),
    [loadDirectory, notification, t],
  )

  useEffect(() => {
    if (!activeFileSession) {
      lastActiveFileSessionRef.current = null
      setPathInput('/')
      setFileContextMenu(null)
      setPermissionTarget(null)
      setTextEditorTarget(null)
      setImageViewerTarget(null)
      setAdvancedRenameSource(null)
      globalFileSearchRuntime.closeSearch(globalFileSearchOwnerId)
      pendingSearchRevealRef.current = null
      return
    }
    const previousSession = lastActiveFileSessionRef.current
    const connectionGeneration = activeFileSession.connection_generation ?? 0
    const fileSessionChanged = previousSession?.id !== activeFileSession.id
    const connectionChanged = fileSessionChanged
      || previousSession?.connectionGeneration !== connectionGeneration
    lastActiveFileSessionRef.current = {
      id: activeFileSession.id,
      connectionGeneration,
    }
    if (connectionChanged) {
      const cached = getFilesWorkspaceSessionState(
        workspaceStatesRef.current,
        activeFileSession.id,
        activeFileSession.current_path || '/',
      )
      setPathInput(cached.committedPath)
      setEditingPath(false)
      setFileContextMenu(null)
      setPermissionTarget(null)
      setImageViewerTarget(null)
      setAdvancedRenameSource(null)
      globalFileSearchRuntime.closeSearch(globalFileSearchOwnerId)
      pendingSearchRevealRef.current = null
      if (fileSessionChanged) {
        setTextEditorTarget(null)
      }
    }
  }, [activeFileSession, globalFileSearchOwnerId, globalFileSearchRuntime])

  useEffect(() => {
    if (!editingPath) {
      setPathInput(currentPath)
    }
  }, [activeFileSessionId, currentPath, editingPath])

  useEffect(() => {
    if (
      activeFileSession?.status === 'connected'
      && !activeFileSessionClosing
    ) {
      return
    }
    globalFileSearchRuntime.closeSearch(globalFileSearchOwnerId)
    pendingSearchRevealRef.current = null
  }, [
    activeFileSession?.status,
    activeFileSessionClosing,
    globalFileSearchOwnerId,
    globalFileSearchRuntime,
  ])

  useEffect(() => () => {
    globalFileSearchRuntime.closeSearch(globalFileSearchOwnerId)
  }, [globalFileSearchOwnerId, globalFileSearchRuntime])

  useEffect(() => {
    const fileSessionIds = new Set(data.fileSessions.map((session) => session.id))
    retainWorkspaceSessions(fileSessionIds)
  }, [data.fileSessions, retainWorkspaceSessions])

  useEffect(() => {
    if (auxiliarySurface === 'none' || sidePanelMode === 'none') {
      return undefined
    }
    const keepNarrowPanelsExclusive = () => {
      if (window.innerWidth < 1280) {
        if (sidePanelRef.current?.contains(document.activeElement)) {
          if (sidePanelModeRef.current === 'details') {
            pendingPanelFocusRestoreRef.current = 'inspector'
          }
        }
        updateSidePanelMode('none')
      }
    }
    keepNarrowPanelsExclusive()
    window.addEventListener('resize', keepNarrowPanelsExclusive)
    return () => window.removeEventListener('resize', keepNarrowPanelsExclusive)
  }, [auxiliarySurface, sidePanelMode, updateSidePanelMode])

  const transferRefreshActiveDirectory = useMemo(() => activeFileSessionId ? {
    fileSessionId: activeFileSessionId,
    path: currentPath,
    connected: fileSessionConnected,
  } : null, [activeFileSessionId, currentPath, fileSessionConnected])
  const {
    localRefreshRequests,
    trackUploadRefreshTask,
    trackDownloadRefreshTask,
  } = useFilesTransferRefresh({
    transfers,
    remoteCopyRefreshVersion,
    consumeRemoteCopyRefreshEvents: consumeFilesRemoteCopyRefreshEvents,
    activeDirectory: transferRefreshActiveDirectory,
    automaticDirectoryRefreshEnabled: automaticRemoteRequestsEnabled,
    loadDirectory,
    trackWorkspaceUploadRefreshTask,
    hasUploadRefreshTask,
    consumeUploadRefreshTask,
    pruneUploadRefreshTasks,
    markDirectoryDirty,
  })

  useFileSessionStatusSync({
    enabled: automaticRemoteRequestsEnabled,
    gateway: api,
    fileSessions: data.fileSessions,
    closingFileSessionIds: closingFileSessionIdSet,
    onUpdateFileSession,
  })

  useEffect(() => {
    if (!fileContextMenu) {
      return undefined
    }

    const closeOnPointerDown = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-files-row-menu]')) {
        return
      }
      setFileContextMenu(null)
    }
    const closeOnKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFileContextMenu(null)
      }
    }
    const closeOnBlur = () => setFileContextMenu(null)

    window.addEventListener('pointerdown', closeOnPointerDown)
    window.addEventListener('keydown', closeOnKeyDown)
    window.addEventListener('blur', closeOnBlur)
    return () => {
      window.removeEventListener('pointerdown', closeOnPointerDown)
      window.removeEventListener('keydown', closeOnKeyDown)
      window.removeEventListener('blur', closeOnBlur)
    }
  }, [fileContextMenu])

  const cancelRecoveryForFileSession = useCallback((fileSessionId: string) => {
    if (!cancelFileSessionRecoveryAttempt(
      fileSessionRecoveryAttemptsRef.current,
      fileSessionId,
    )) {
      return
    }
    notification.destroy(`files-session-recovery-${fileSessionId}`)
    setFileSessionRecoveryAttempts(new Map(fileSessionRecoveryAttemptsRef.current))
  }, [notification])

  useEffect(() => {
    closingFileSessionIds.forEach(cancelRecoveryForFileSession)
  }, [cancelRecoveryForFileSession, closingFileSessionIds])

  const closeFileSessionTab = useCallback(
    async (fileSessionId: string) => {
      if (closingFileSessionIdSet.has(fileSessionId)) {
        return false
      }
      cancelRecoveryForFileSession(fileSessionId)
      return onCloseFileSession(fileSessionId)
    },
    [cancelRecoveryForFileSession, closingFileSessionIdSet, onCloseFileSession],
  )

  const closeFileSessionFromTab = useCallback(
    (event: MouseEvent<HTMLElement>, fileSessionId: string) => {
      if (event.button !== 1) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      void closeFileSessionTab(fileSessionId)
    },
    [closeFileSessionTab],
  )

  const notifyError = (actionError: unknown) => {
    notification.error({
      title: t('app.error'),
      description: actionError instanceof Error ? actionError.message : t('app.error'),
      duration: 5,
      role: 'alert',
      className: termousNotificationClassName,
    })
  }

  const runFileAction = async (action: () => Promise<void>, success?: string) => {
    try {
      await action()
      if (success) {
        notification.success({ title: success, duration: 3, role: 'status', className: termousNotificationClassName })
      }
    } catch (actionError) {
      notifyError(actionError)
    }
  }

  const isCurrentFileListingAvailable = (
    fileSessionId: string,
    connectionGeneration: number,
  ) => {
    const fileSession = fileSessionsRef.current.find(
      (session) => session.id === fileSessionId,
    )
    const viewState = workspaceStatesRef.current[fileSessionId]
    return (
      fileSession?.status === 'connected'
      && !closingFileSessionIdsRef.current.has(fileSessionId)
      && (fileSession.connection_generation ?? 0) === connectionGeneration
      && viewState?.listing !== null
      && viewState?.listingConnectionGeneration === connectionGeneration
    )
  }

  const requireCurrentFileListing = (
    fileSessionId: string,
    connectionGeneration: number,
  ) => {
    if (isCurrentFileListingAvailable(fileSessionId, connectionGeneration)) {
      return
    }
    const connectionError = new Error(t('files.connectionRequired'))
    notifyError(connectionError)
    throw connectionError
  }

  const publishFileSessionRecoveryState = useCallback(() => {
    setFileSessionRecoveryAttempts(new Map(fileSessionRecoveryAttemptsRef.current))
  }, [])

  const adoptDirectoryStateForRecoveredSession = useCallback((
    originalSessionId: string,
    recovered: FileSession,
  ) => {
    adoptWorkspaceSession(
      originalSessionId,
      recovered.id,
      recovered.current_path || '/',
    )
  }, [adoptWorkspaceSession])

  const notifyFileSessionRecoveryFailure = useCallback((
    sourceSessionId: string,
    errorCode: string,
  ) => {
    notification.error({
      key: `files-session-recovery-${sourceSessionId}`,
      title: t('workbench.files.recoveryFailed'),
      description: fileSessionRecoveryErrorMessage(errorCode, t),
      duration: 4,
      role: 'alert',
      className: termousNotificationClassName,
    })
  }, [notification, t])

  const recoverFileSession = useCallback(async (session: FileSession) => {
    if (findFileSessionRecoveryAttempt(fileSessionRecoveryAttemptsRef.current, session.id)) {
      return
    }
    if (!session.file_access_profile_id) {
      notifyFileSessionRecoveryFailure(session.id, 'FILE_ACCESS_PROFILE_NOT_FOUND')
      return
    }
    const attempt: FileSessionRecoveryAttempt = {
      originalSessionId: session.id,
      targetSessionId: session.id,
      phase: 'requesting',
    }
    notification.destroy(`files-session-recovery-${session.id}`)
    fileSessionRecoveryAttemptsRef.current.set(session.id, attempt)
    publishFileSessionRecoveryState()
    try {
      let recovered: FileSession
      const createReplacement = fileSessionRecoveryRequestMethod(session) === 'create'
      if (!createReplacement) {
        try {
          recovered = await onReconnectFileSession(session.id)
        } catch (error) {
          if (!shouldCreateFileSessionAfterReconnect(error)) {
            throw error
          }
          recovered = await onConnectFileSession({
            fileAccessProfileId: session.file_access_profile_id,
            sourceSessionId: session.source_session_id,
            initialPath: normalizeRemotePath(currentPath || session.current_path || '/'),
            replacedFileSessionId: session.id,
          })
        }
      } else {
        recovered = await onConnectFileSession({
          fileAccessProfileId: session.file_access_profile_id,
          sourceSessionId: session.source_session_id,
          initialPath: normalizeRemotePath(currentPath || session.current_path || '/'),
          replacedFileSessionId: session.id,
        })
      }
      adoptDirectoryStateForRecoveredSession(session.id, recovered)
      attempt.targetSessionId = recovered.id
      attempt.phase = 'waiting_ready'
      attempt.connectionGeneration = recovered.connection_generation
      fileSessionRecoveryAttemptsRef.current.set(attempt.originalSessionId, attempt)
      publishFileSessionRecoveryState()
    } catch (error) {
      fileSessionRecoveryAttemptsRef.current.delete(attempt.originalSessionId)
      publishFileSessionRecoveryState()
      if (isFileSessionRecoverySupersededError(error)) {
        return
      }
      notifyFileSessionRecoveryFailure(
        attempt.originalSessionId,
        fileSessionRecoveryErrorCode(error),
      )
    }
  }, [
    adoptDirectoryStateForRecoveredSession,
    currentPath,
    notifyFileSessionRecoveryFailure,
    notification,
    onConnectFileSession,
    onReconnectFileSession,
    publishFileSessionRecoveryState,
  ])

  useEffect(() => {
    let changed = false
    const failures: Array<{ sourceSessionId: string; errorCode: string }> = []
    for (const [originalSessionId, attempt] of fileSessionRecoveryAttemptsRef.current) {
      const session = data.fileSessions.find((item) => item.id === attempt.targetSessionId)
      const outcome = fileSessionRecoveryOutcome(attempt, session)
      if (outcome === 'pending') {
        continue
      }
      fileSessionRecoveryAttemptsRef.current.delete(originalSessionId)
      changed = true
      if (outcome === 'failed') {
        failures.push({
          sourceSessionId: originalSessionId,
          errorCode: session?.error_code || 'SFTP_RECONNECT_FAILED',
        })
      } else {
        notification.destroy(`files-session-recovery-${originalSessionId}`)
      }
    }
    if (changed) {
      publishFileSessionRecoveryState()
    }
    failures.forEach(({ sourceSessionId, errorCode }) => {
      notifyFileSessionRecoveryFailure(sourceSessionId, errorCode)
    })
  }, [
    data.fileSessions,
    fileSessionRecoveryAttempts,
    notifyFileSessionRecoveryFailure,
    notification,
    publishFileSessionRecoveryState,
  ])

  const uploadLocalPaths = async (source: LocalGrantSource, paths: string[], targetPath = currentPath) => {
    const fileSessionId = activeFileSessionIdRef.current
    const fileSession = fileSessionsRef.current.find(
      (session) => session.id === fileSessionId,
    )
    const connectionGeneration = fileSession?.connection_generation ?? 0
    const remoteDir = normalizeRemotePath(targetPath)
    const isCurrentUploadSession = () => (
      activeFileSessionIdRef.current === fileSessionId
      && isCurrentFileListingAvailable(fileSessionId, connectionGeneration)
    )
    if (
      !fileSessionId
      || source !== 'clipboard' && paths.length === 0
      || !fileOperationCapabilities(fileSession).receive
      || !isCurrentUploadSession()
    ) {
      return false
    }

    try {
      const selection = source === 'clipboard' ? await readClipboardUpload(fileSession!) : null
      if (source === 'clipboard' && !selection) return false
      const task = await createUploadWithConflictDecision({
        source,
        paths: selection?.paths ?? paths,
        targetPath: remoteDir,
        createGrant: selection?.createGrant ?? api.createLocalFileGrant,
        releaseGrant: api.releaseLocalFileGrant,
        stat: (path) => api.statFileSessionFile(fileSessionId, path),
        requestPolicy: uploadConflictDecision.requestPolicy,
        isCurrent: isCurrentUploadSession,
        createUpload: async (grantId, overwriteItemIds, overwriteConfirmations) => {
          const pendingId = startPendingTransferOperation({
            hostId: fileSession?.host_id ?? '',
            fileSessionId,
            title: t('files.fileOperationUploadTitle'),
            description: t('files.fileOperationTransferCreate'),
            progress: 0,
            status: 'running',
            indeterminate: true,
          })
          try {
            const nextTask = await api.createFileSessionUploadTransfer(
              fileSessionId,
              grantId,
              remoteDir,
              'rename',
              overwriteItemIds,
              overwriteConfirmations,
              connectionGeneration,
            )
            trackUploadRefreshTask(nextTask)
            upsertTransfer(nextTask)
            removePendingTransferOperation(pendingId)
            return nextTask
          } catch (actionError) {
            failPendingTransferOperation(pendingId, t('files.fileOperationTransferFailed'))
            throw actionError
          }
        },
      })
      if (!task) {
        return true
      }
      notification.success({
        title: t('files.transferCreated'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
    } catch (actionError) {
      if (source === 'clipboard' && actionError instanceof TermousApiError && actionError.code.startsWith('FILE_CLIPBOARD_')) {
        notification.error({ title: t('files.systemClipboard.pasteFailed'), description: t(`files.systemClipboard.errors.${actionError.code}`, { defaultValue: t('files.operationFailed') }), className: termousNotificationClassName })
      } else notifyError(actionError)
    }
    return true
  }

  const downloadPathsToLocalDir = async (
    paths: string[],
    localDir: string,
    source: Pick<DownloadDestinationRequest, 'fileSessionId' | 'hostId' | 'connectionGeneration'> = {
      fileSessionId: activeFileSession?.id ?? '',
      hostId: activeFileSession?.host_id ?? '',
      connectionGeneration: activeFileSession?.connection_generation ?? 0,
    },
    mappingId?: string,
    signal?: AbortSignal,
  ) => {
    const currentSession = fileSessionsRef.current.find((session) => session.id === source.fileSessionId)
    if (
      signal?.aborted
      ||
      paths.length === 0
      || !currentSession
      || currentSession.host_id !== source.hostId
      || !isCurrentFileListingAvailable(
        currentSession.id,
        source.connectionGeneration,
      )
    ) {
      return false
    }
    let created = false
    await runFileAction(async () => {
      const pendingId = startPendingTransferOperation({
        hostId: source.hostId,
        fileSessionId: source.fileSessionId,
        title: t('files.fileOperationDownloadTitle'),
        description: t('files.fileOperationTransferCreate'),
        progress: 0,
        status: 'running',
        indeterminate: true,
      })
      try {
        const latestSession = fileSessionsRef.current.find((session) => session.id === source.fileSessionId)
        if (
          signal?.aborted
          ||
          !latestSession
          || latestSession.host_id !== source.hostId
          || !isCurrentFileListingAvailable(
            latestSession.id,
            source.connectionGeneration,
          )
        ) {
          throw new Error(t('files.connectionRequired'))
        }
        const task = await api.createFileSessionDownloadTransfer(
          source.fileSessionId,
          paths,
          localDir,
          'rename',
          signal,
        )
        trackDownloadRefreshTask(task, mappingId)
        upsertTransfer(task)
        removePendingTransferOperation(pendingId)
        created = true
      } catch (actionError) {
        if (signal?.aborted) {
          removePendingTransferOperation(pendingId)
          return
        }
        failPendingTransferOperation(pendingId, t('files.fileOperationTransferFailed'))
        throw actionError
      }
    })
    if (created) {
      notification.success({
        title: t('files.transferCreated'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
    }
    return created
  }

  const downloadPaths = async (paths: string[]) => {
    if (!activeFileSessionId || !fileActionsEnabled || paths.length === 0 || !operationCapabilities.transfer) {
      return
    }
    const filesBridge = getTermousBridge()?.files
    const localDirs = await filesBridge?.pickDirectory()
    const localDir = localDirs?.[0]
    if (!localDir) {
      return
    }
    await downloadPathsToLocalDir(paths, localDir)
  }

  const downloadToLocalTarget = async (
    request: LocalDownloadRequest,
    signal?: AbortSignal,
  ) => {
    const mapping = localPathMappingsRef.current.find(
      (item) => item.id === request.target.mappingId,
    )
    if (
      !mapping?.available
      || mapping.path !== request.target.mappingPath
      || !isLocalPathWithin(request.target.path, mapping.path)
      || signal?.aborted
    ) {
      return false
    }
    const source = {
      fileSessionId: request.selection.fileSessionId,
      hostId: request.selection.hostId,
      connectionGeneration: Number(request.selection.connectionGeneration),
    }
    const operationKey = JSON.stringify([
      source.fileSessionId,
      source.hostId,
      source.connectionGeneration,
      request.target.mappingId,
      request.target.path,
      [...request.selection.paths].sort(),
    ])
    if (localDownloadTaskRef.current) {
      return false
    }
    const operation = downloadPathsToLocalDir(
      [...request.selection.paths],
      request.target.path,
      source,
      request.target.mappingId,
      signal,
    )
    localDownloadTaskRef.current = { key: operationKey, promise: operation }
    try {
      return await operation
    } finally {
      if (
        localDownloadTaskRef.current?.key === operationKey
        && localDownloadTaskRef.current.promise === operation
      ) {
        localDownloadTaskRef.current = null
      }
    }
  }

  const moveRemotePathsToDirectory = async (
    transaction: RemoteFileDragTransaction,
    targetPath: string,
  ) => {
    const clipboardSnapshot = remoteClipboard
    const currentSession = fileSessionsRef.current.find(
      (session) => session.id === activeFileSessionIdRef.current,
    )
    if (!currentSession || !fileOperationCapabilities(currentSession).rename) {
      return
    }
    if (!isCurrentFileListingAvailable(
      currentSession.id,
      currentSession.connection_generation ?? 0,
    )) {
      return
    }
    const initialValidation = validateRemoteFileDrag(transaction, {
      connected:
        currentSession.status === 'connected'
        && !closingFileSessionIdsRef.current.has(currentSession.id),
      fileSessionId: currentSession.id,
      hostId: currentSession.host_id,
      connectionGeneration: currentSession.connection_generation ?? 0,
    })
    if (!initialValidation.ok) {
      return
    }
    await runFileAction(async () => {
      const latestSession = fileSessionsRef.current.find(
        (session) => session.id === transaction.fileSessionId,
      )
      const latestValidation = latestSession
        ? validateRemoteFileDrag(transaction, {
            connected:
              latestSession.status === 'connected'
              && activeFileSessionIdRef.current === latestSession.id
              && !closingFileSessionIdsRef.current.has(latestSession.id),
            fileSessionId: latestSession.id,
            hostId: latestSession.host_id,
            connectionGeneration: latestSession.connection_generation ?? 0,
          })
        : null
      if (!latestSession || !latestValidation?.ok) {
        throw new Error(t('files.connectionRequired'))
      }
      const task = await api.createFileSessionMoveOperation(
        transaction.fileSessionId, latestSession.connection_generation ?? 0, [...transaction.paths], targetPath, 'rename',
      )
      setMoveOperation({ task, clipboard: clipboardSnapshot })
    }, t('files.move.started'))
  }

  const pasteRemoteClipboard = async () => {
    if (
      !fileActionsEnabled
      || !remoteClipboard
      || !activeFileSession
      || !operationCapabilities.receive
      || remoteClipboard.mode === 'cut' && (remoteClipboard.fileSessionId !== activeFileSession.id || !operationCapabilities.rename)
      || !isCurrentFileListingAvailable(
        remoteClipboard.fileSessionId,
        remoteClipboard.connectionGeneration,
      )
    ) {
      return false
    }
    const clipboardSnapshot = remoteClipboard
    const targetSessionId = activeFileSession.id
    const targetGeneration = activeFileSession.connection_generation ?? 0
    await runFileAction(async () => {
      requireCurrentFileListing(targetSessionId, targetGeneration)
      if (clipboardSnapshot.mode === 'cut') {
        const task = await api.createFileSessionMoveOperation(targetSessionId, targetGeneration, clipboardSnapshot.paths, currentPath, 'rename')
        setMoveOperation({ task, clipboard: clipboardSnapshot })
      } else {
        const created = await api.createRemoteCopyTransfer({
          source_file_session_id: clipboardSnapshot.fileSessionId,
          source_connection_generation: clipboardSnapshot.connectionGeneration,
          target_file_session_id: targetSessionId, target_connection_generation: targetGeneration,
          source_paths: clipboardSnapshot.paths, target_dir: currentPath,
          target_dir_mode: 'require_existing', overwrite_policy: 'rename',
        })
        handleRemoteCopyCreated([created])
      }
      await loadDirectory(currentPath, { kind: 'refresh' })
    }, t(clipboardSnapshot.mode === 'cut' ? 'files.move.started' : 'files.operationDone'))
    return true
  }

  const pasteFromClipboard = async () => {
    if (pastePendingRef.current || !fileActionsEnabled || !operationCapabilities.receive) return
    const targetSessionId = activeFileSession?.id ?? ''
    const targetGeneration = activeFileSession?.connection_generation ?? 0
    const isCurrent = () => activeFileSessionIdRef.current === targetSessionId && isCurrentFileListingAvailable(targetSessionId, targetGeneration)
    pastePendingRef.current = true
    setPastePending(true)
    try {
      if (remoteClipboard) {
        const useInternal = await isFileClipboardCurrent(remoteClipboard.systemStamp)
        if (!isCurrent()) return
        if (useInternal) { await pasteRemoteClipboard(); return }
        setRemoteClipboard(current => current === remoteClipboard ? null : current)
      }
      if (!isCurrent()) return
      if (await uploadLocalPaths('clipboard', [])) return
      notification.info({ title: t('files.systemClipboard.pasteEmpty'), className: termousNotificationClassName })
    } catch (error) {
      notification.error({ title: t('files.systemClipboard.pasteFailed'), description: error instanceof TermousApiError ? t(`files.systemClipboard.errors.${error.code}`, { defaultValue: t('files.operationFailed') }) : t('files.operationFailed'), className: termousNotificationClassName })
    } finally { pastePendingRef.current = false; setPastePending(false) }
  }

  const openCreateDirectory = () => {
    if (!fileActionsEnabled || !activeFileSessionId || !operationCapabilities.create) {
      return
    }
    const fileSessionId = activeFileSessionId
    const connectionGeneration = activeFileSessionConnectionGeneration
    let name = ''
    modal.confirm({
      title: t('files.newFolder'),
      icon: null,
      content: <Input autoFocus placeholder={t('files.folderName')} onChange={(event) => { name = event.target.value }} />,
      okText: t('app.create'),
      cancelText: t('app.cancel'),
      className: `${confirmDialogStyles.modal} confirm-modal`,
      rootClassName: `${confirmDialogStyles['modal-root']} ${modalSurfaceStyles.root} termous-modal-root`,
      onOk: async () => {
        requireCurrentFileListing(fileSessionId, connectionGeneration)
        const cleanName = name.trim()
        if (!cleanName) {
          throw new Error(t('files.nameRequired'))
        }
        const target = joinPath(currentPath, cleanName)
        await api.mkdirFileSessionFile(fileSessionId, target)
        await loadDirectory(currentPath, { kind: 'refresh' })
      },
    })
  }

  const openRename = (entry = selectedEntries[0]) => {
    if (!entry || !fileActionsEnabled || !activeFileSessionId || !operationCapabilities.rename) {
      return
    }
    setRenameTarget({ entry, fileSessionId: activeFileSessionId, connectionGeneration: activeFileSessionConnectionGeneration })
  }

  const openAdvancedRename = (entry = selectedEntries[0]) => {
    if (!entry || !fileActionsEnabled || !activeFileSession || !workspaceViewState.listing || !operationCapabilities.batchRename) {
      return
    }
    const snapshot = snapshotRemoteFileActionSelection(entry, selectedPaths, entries)
    if (!snapshot) {
      notification.error({
        title: t('files.operationFailed'),
        duration: 4,
        role: 'alert',
        className: termousNotificationClassName,
      })
      return
    }
    const sourceValidation = validateAdvancedRenameSource(snapshot.entries)
    if (!sourceValidation.valid) {
      notification.warning({
        title: sourceValidation.reason === 'too_many'
          ? t('files.advancedRename.selectionLimit', { limit: advancedRenameSourceLimit })
          : t('files.advancedRename.unsupportedSelection'),
        duration: 4,
        role: 'alert',
        className: termousNotificationClassName,
      })
      return
    }
    setAdvancedRenameSource({
      fileSessionId: activeFileSession.id,
      connectionGeneration: activeFileSession.connection_generation ?? 0,
      directory: normalizeRemotePath(workspaceViewState.listing.path || currentPath),
      entries: snapshot.entries,
    })
  }

  const openPermissions = (entry = selectedEntries[0]) => {
    if (!entry || !fileActionsEnabled || !activeFileSessionId || !operationCapabilities.permissions) {
      return
    }
    setPermissionTarget({ fileSessionId: activeFileSessionId, entry })
    setActiveEntry(entry)
    setSelectedPaths([entry.path])
  }

  const openFileEntry = (entry = selectedEntries[0]) => {
    if (!entry || !fileActionsEnabled || !operationCapabilities.read) {
      return
    }
    if (entry.kind !== 'file') {
      notification.warning({
        title: t('files.openFileOnlyFiles'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
      return
    }
    setActiveEntry(entry)
    setSelectedPaths([entry.path])
    if (isPreviewableImageEntry(entry)) {
      setTextEditorTarget(null)
      setImageViewerTarget({
        fileSessionId: activeFileSessionId,
        path: entry.path,
      })
      return
    }
    setImageViewerTarget(null)
    setTextEditorTarget({
      fileSessionId: activeFileSessionId,
      path: entry.path,
    })
  }

  const handleTextFileSaved = (fileSessionId: string, entry: RemoteFileEntry) => {
    updateExistingWorkspaceSession(fileSessionId, (current) => ({
      ...current,
      listing: current.listing
        ? {
            ...current.listing,
            entries: current.listing.entries.map((item) => (
              item.path === entry.path ? entry : item
            )),
          }
        : null,
      focusedPath: entry.path,
      selectedPaths: [entry.path],
      anchorPath: entry.path,
    }))
  }

  const applyPermissions = async (
    fileSessionId: string,
    entry: RemoteFileEntry,
    mode: string,
  ) => {
    const requestSession = fileSessionsRef.current.find(
      (session) => session.id === fileSessionId,
    )
    try {
      requireCurrentFileListing(
        fileSessionId,
        requestSession?.connection_generation ?? 0,
      )
    } catch {
      setPermissionTarget(null)
      return
    }
    if (!requestSession) {
      setPermissionTarget(null)
      return
    }
    const requestGeneration = requestSession.connection_generation ?? 0
    setPermissionSaving(true)
    try {
      const updated = await api.chmodFileSessionFile(fileSessionId, entry.path, mode)
      const currentSession = fileSessionsRef.current.find(
        (session) => session.id === fileSessionId,
      )
      if (
        currentSession?.status !== 'connected'
        || (currentSession.connection_generation ?? 0) !== requestGeneration
        || closingFileSessionIdsRef.current.has(fileSessionId)
      ) {
        return
      }
      updateExistingWorkspaceSession(fileSessionId, (current) => ({
        ...current,
        listing: current.listing
          ? {
              ...current.listing,
              entries: current.listing.entries.map((item) => (
                item.path === updated.path ? updated : item
              )),
            }
          : null,
        focusedPath: updated.path,
        selectedPaths: [updated.path],
        anchorPath: updated.path,
      }))
      setPermissionTarget((current) => (
        current?.fileSessionId === fileSessionId ? null : current
      ))
      notification.success({
        title: t('files.permissionsUpdated'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
    } catch (actionError) {
      notifyError(actionError)
    } finally {
      setPermissionSaving(false)
    }
  }

  const confirmDelete = (paths = selectedPaths) => {
    if (!activeFileSessionId || !fileActionsEnabled || paths.length === 0 || !operationCapabilities.remove || deleteSource) {
      return false
    }
    setDeleteSource({ fileSessionId: activeFileSessionId, generation: activeFileSessionConnectionGeneration, paths: [...paths] })
    return true
  }

  const pickFiles = async () => {
    if (!operationCapabilities.receive) return
    const filesBridge = getTermousBridge()?.files
    const paths = await filesBridge?.pickFiles()
    await uploadLocalPaths('picker', paths ?? [])
  }

  const pickFolder = async () => {
    if (!operationCapabilities.receive) return
    const filesBridge = getTermousBridge()?.files
    const paths = await filesBridge?.pickDirectory()
    await uploadLocalPaths('picker', paths ?? [])
  }

  const copySelected = (mode: 'copy' | 'cut', paths = selectedPaths) => {
    if (paths.length === 0 || !activeFileSession || !fileActionsEnabled || (mode === 'cut' ? !operationCapabilities.rename : !operationCapabilities.transfer)) {
      return 'fallthrough' as const
    }
    setRemoteClipboard({
      systemStamp: captureFileClipboard(),
      mode,
      fileSessionId: activeFileSession.id,
      hostId: activeFileSession.host_id,
      connectionGeneration: activeFileSession.connection_generation ?? 0,
      paths,
    })
    notification.success({ title: mode === 'cut' ? t('files.cutReady') : t('files.copyReady'), duration: 2 })
    return 'handled' as const
  }

  const enterEntry = (entry: RemoteFileEntry) => {
    if (!fileActionsEnabled) {
      return
    }
    setActiveEntry(entry)
    if (entry.kind === 'directory') {
      void loadDirectory(entry.path)
      return
    }
    openFileEntry(entry)
  }

  const handleFilePageMouseDown = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 3) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const target = getFilesWorkspaceHistoryTarget(workspaceViewState, 'back')
    if (!target) {
      return
    }
    void loadDirectory(target.path, {
      historyMode: 'traverse',
      historyIndex: target.historyIndex,
    })
  }

  const notifyRemoteMoveUnavailable = () => {
    notification.warning({
      title: t('files.remoteMoveUnavailable'),
      duration: 3,
      role: 'status',
      className: termousNotificationClassName,
    })
  }

  const notifyDroppedPathsUnavailable = () => {
    notification.warning({
      title: t('files.dropPathUnavailable'),
      duration: 4,
      role: 'status',
      className: termousNotificationClassName,
    })
  }

  const {
    dragActive,
    dropTargetDirectoryPath,
    remoteMoveDrag,
    remoteMoveTargetPath,
    localDownloadDropActive,
    clearDropTargets,
    resetDragState,
    handleLocalConsoleDropActiveChange,
    handleLocalQuickTargetDropActiveChange,
    onBreadcrumbDragOver,
    onBreadcrumbDragLeave,
    onBreadcrumbDrop,
    onDragEnter,
    onDragOver,
    onDragLeave,
    onDrop,
    startRemoteMoveDrag,
    updateRemoteMoveTarget,
    leaveRemoteMoveTarget,
    dropRemoteMoveTarget,
  } = useFilesWorkspaceDragController({
    filesTableShellRef,
    activeFileSession,
    activeFileSessionClosing,
    fileActionsEnabled,
    loading,
    currentPath,
    entries,
    selectedPaths,
    fileSessionsRef,
    activeFileSessionIdRef,
    closingFileSessionIdsRef,
    previewClassNames: {
      root: styles['files-remote-drag-preview'],
      label: styles['files-remote-drag-preview-label'],
      count: styles['files-remote-drag-preview-count'],
    },
    onSelectPaths: setSelectedPaths,
    onSetActiveEntry: setActiveEntry,
    onUploadLocalPaths: async (paths, targetPath) => { await uploadLocalPaths('drop', paths, targetPath) },
    onMoveRemotePathsToDirectory: moveRemotePathsToDirectory,
    onRemoteMoveUnavailable: notifyRemoteMoveUnavailable,
    onDroppedPathsUnavailable: notifyDroppedPathsUnavailable,
  })
  clearDragDropTargetsRef.current = clearDropTargets

  const dropTargetDirectory = useMemo(
    () => entries.find(
      (entry) => entry.kind === 'directory' && entry.path === dropTargetDirectoryPath,
    ) ?? null,
    [dropTargetDirectoryPath, entries],
  )
  const remoteMoveTargetDirectory = useMemo(
    () => entries.find(
      (entry) => entry.kind === 'directory' && entry.path === remoteMoveTargetPath,
    ) ?? null,
    [remoteMoveTargetPath, entries],
  )
  const dropTargetDirectoryName = dropTargetDirectory?.name
    ?? (dropTargetDirectoryPath ? remotePathDisplayName(dropTargetDirectoryPath) : '')
  const remoteMoveTargetDirectoryName = remoteMoveTargetDirectory?.name
    ?? (remoteMoveTargetPath ? remotePathDisplayName(remoteMoveTargetPath) : '')

  const actionDisabled = !fileActionsEnabled || loading
  const directoryMount = useDirectoryMount(activeFileSession, currentPath, !actionDisabled, t)
  const navigationDisabled = !fileSessionConnected || (
    workspaceViewState.directoryStatus === 'initial_loading'
    && !workspaceViewState.listing
  )
  useEffect(() => {
    if (!fileActionsEnabled) {
      setFileContextMenu(null)
      setPermissionTarget(null)
      setDownloadDestinationRequest(null)
      setAdvancedRenameSource(null)
      updateActiveWorkspaceView((current) => (
        current.focusedPath === null
        && current.selectedPaths.length === 0
        && current.anchorPath === null
          ? current
          : {
              ...current,
              focusedPath: null,
              selectedPaths: [],
              anchorPath: null,
            }
      ))
    }
  }, [fileActionsEnabled, updateActiveWorkspaceView])

  useEffect(() => {
    setRemoteClipboard((current) => {
      if (!current) {
        return null
      }
      const sourceSession = data.fileSessions.find(
        (session) => session.id === current.fileSessionId,
      )
      if (
        sourceSession?.status !== 'connected'
        || sourceSession.host_id !== current.hostId
        || (sourceSession.connection_generation ?? 0)
          !== current.connectionGeneration
        || closingFileSessionIdsRef.current.has(current.fileSessionId)
      ) {
        return null
      }
      return current
    })
  }, [data.fileSessions])

  useEffect(() => {
    if (!remoteCopySource) {
      return
    }
    const sourceSession = data.fileSessions.find(
      (session) => session.id === remoteCopySource.fileSessionId,
    )
    if (
      sourceSession?.status !== 'connected'
      || sourceSession.host_id !== remoteCopySource.hostId
      || (sourceSession.connection_generation ?? 0) !== remoteCopySource.connectionGeneration
      || closingFileSessionIdsRef.current.has(remoteCopySource.fileSessionId)
    ) {
      setRemoteCopySource(null)
    }
  }, [data.fileSessions, remoteCopySource])

  useEffect(() => {
    if (
      downloadDestinationRequest
      && (
        !activeFileSession
        || !fileActionsEnabled
        || downloadDestinationRequest.fileSessionId !== activeFileSession.id
        || downloadDestinationRequest.hostId !== activeFileSession.host_id
        || downloadDestinationRequest.connectionGeneration !== (activeFileSession.connection_generation ?? 0)
      )
    ) {
      setDownloadDestinationRequest(null)
    }
  }, [activeFileSession, downloadDestinationRequest, fileActionsEnabled])

  useEffect(() => {
    if (auxiliarySurface !== 'local') {
      setDownloadDestinationRequest(null)
    }
  }, [auxiliarySurface])

  useEffect(() => {
    if (!activeFileSessionClosing) {
      return
    }
    setFileContextMenu(null)
    setImageViewerTarget(null)
    setPermissionTarget(null)
    setAdvancedRenameSource(null)
  }, [activeFileSessionClosing])

  useEffect(() => {
    if (
      advancedRenameSource
      && !isAdvancedRenameSourceSessionCurrent(
        advancedRenameSource,
        activeFileSession,
        activeFileSessionClosing,
      )
    ) {
      setAdvancedRenameSource(null)
    }
  }, [activeFileSession, activeFileSessionClosing, advancedRenameSource])

  const orderedEntryPaths = useMemo(
    () => entries.map((entry) => entry.path),
    [entries],
  )
  const selectEntry = useCallback((
    entry: RemoteFileEntry,
    modifiers: {
      ctrlKey?: boolean
      metaKey?: boolean
      shiftKey?: boolean
      contextMenu?: boolean
    } = {},
  ) => {
    updateActiveWorkspaceView((current) => applyFilesWorkspaceSelection(
      current,
      orderedEntryPaths,
      entry.path,
      modifiers,
    ))
  }, [orderedEntryPaths, updateActiveWorkspaceView])
  const focusEntry = useCallback((entry: RemoteFileEntry) => {
    updateActiveWorkspaceView((current) => ({
      ...current,
      focusedPath: entry.path,
    }))
  }, [updateActiveWorkspaceView])

  const rowMenu = (entry: RemoteFileEntry): MenuProps['items'] => {
    const items = buildRemoteFileActionMenu(entry, t, {
      mountDirectory: directoryMount.available(entry, selectedPaths),
      capabilities: activeFileSession?.capabilities,
      systemCopy: systemClipboard.visible,
      systemCopyUnavailable: systemClipboard.available ? undefined : t(systemClipboardReasonKey(systemClipboard.reason)),
    }) ?? []
    return items.flatMap((item) => {
      if (!item || !('key' in item) || item.key !== 'download') {
        return [item]
      }
      return [
        item,
        {
          key: 'download-to',
          className: 'files-download-destination-menu-item',
          icon: <FolderDown size={14} aria-hidden="true" />,
          label: t('files.downloadTo'),
        },
      ]
    })
  }
  const runRowMenuAction = (entry: RemoteFileEntry, key: string) => {
    setFileContextMenu(null)
    if (!fileActionsEnabled) {
      return
    }
    if (!(rowMenu(entry) ?? []).some((item) => item && 'key' in item && item.key === key)) return
    const actionPaths = selectedPaths.includes(entry.path)
      ? [...selectedPaths]
      : [entry.path]
    if (!selectedPaths.includes(entry.path)) {
      selectEntry(entry, { contextMenu: true })
    }
    if (key === 'download-to') {
      if (activeFileSession) {
        setDownloadDestinationRequest({
          fileSessionId: activeFileSession.id,
          hostId: activeFileSession.host_id,
          connectionGeneration: activeFileSession.connection_generation ?? 0,
          paths: [...actionPaths],
        })
        openLocalConsole()
      }
      return
    }
    const openRemoteCopy = () => {
      if (!activeFileSession) {
        return
      }
      const snapshot = snapshotRemoteFileActionSelection(
        entry,
        selectedPaths,
        entries,
      )
      if (!snapshot) {
        notification.error({
          title: t('files.operationFailed'),
          duration: 4,
          role: 'alert',
          className: termousNotificationClassName,
        })
        return
      }
      if (!validateRemoteCopySource(snapshot.entries).valid) {
        notification.warning({
          title: t('files.remoteCopy.unsupportedSelection'),
          duration: 4,
          role: 'alert',
          className: termousNotificationClassName,
        })
        return
      }
      setRemoteCopySource({
        hostId: activeFileSession.host_id,
        fileSessionId: activeFileSession.id,
        connectionGeneration: activeFileSession.connection_generation ?? 0,
        entries: snapshot.entries,
      })
    }
    const handlers: RemoteFileActionHandlers = {
      mountDirectory: directoryMount.mount,
      openFile: openFileEntry,
      download: () => void downloadPaths(actionPaths),
      sendToHost: openRemoteCopy,
      copyToSystem: () => { if (activeFileSession) void systemClipboard.copy(activeFileSession, actionPaths) },
      copy: () => {
        if (activeFileSession) {
          setRemoteClipboard({
            systemStamp: captureFileClipboard(),
            mode: 'copy',
            fileSessionId: activeFileSession.id,
            hostId: activeFileSession.host_id,
            connectionGeneration: activeFileSession.connection_generation ?? 0,
            paths: actionPaths,
          })
        }
      },
      cut: () => {
        if (activeFileSession) {
          setRemoteClipboard({
            systemStamp: captureFileClipboard(),
            mode: 'cut',
            fileSessionId: activeFileSession.id,
            hostId: activeFileSession.host_id,
            connectionGeneration: activeFileSession.connection_generation ?? 0,
            paths: actionPaths,
          })
        }
      },
      copyAbsolutePath: () => void runFileAction(
        () => writeClipboardText(formatRemoteFilePathsForClipboard(actionPaths)),
        t('files.absolutePathCopied', { count: actionPaths.length }),
      ),
      permissions: openPermissions,
      rename: openRename,
      advancedRename: openAdvancedRename,
      delete: () => confirmDelete(actionPaths),
    }
    runRemoteFileAction(entry, key, handlers)
  }
  const fileRowMenuProps = (entry: RemoteFileEntry): MenuProps => ({
    items: rowMenu(entry),
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation()
      runRowMenuAction(entry, String(key))
    },
  })
  const fileRowMenuPropsRef = useRef(fileRowMenuProps)
  fileRowMenuPropsRef.current = fileRowMenuProps

  const beginFileColumnResize = (key: FileColumnKey, event: MouseEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    fileResizeCleanupRef.current?.()

    const startX = event.clientX
    const startWidth = fileColumnWidths[key]
    const onMouseMove = (moveEvent: globalThis.MouseEvent) => {
      const nextWidth = Math.min(
        maxFileColumnWidths[key],
        Math.max(minFileColumnWidths[key], Math.round(startWidth + moveEvent.clientX - startX)),
      )
      setFileColumnWidths((current) => current[key] === nextWidth ? current : { ...current, [key]: nextWidth })
    }
    const cleanup = () => {
      delete document.body.dataset.filesColumnResizing
      delete document.body.dataset.filesResizeKey
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', cleanup)
      window.removeEventListener('blur', cleanup)
      fileResizeCleanupRef.current = null
    }

    document.body.dataset.filesColumnResizing = 'true'
    document.body.dataset.filesResizeKey = key
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', cleanup, { once: true })
    window.addEventListener('blur', cleanup, { once: true })
    fileResizeCleanupRef.current = cleanup
  }

  const resizeFileColumnWithKeyboard = (
    key: FileColumnKey,
    event: KeyboardEvent<HTMLSpanElement>,
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const delta = (event.shiftKey ? 48 : 16) * (event.key === 'ArrowLeft' ? -1 : 1)
    setFileColumnWidths((current) => ({
      ...current,
      [key]: Math.min(
        maxFileColumnWidths[key],
        Math.max(minFileColumnWidths[key], current[key] + delta),
      ),
    }))
  }
  const beginFileColumnResizeRef = useRef(beginFileColumnResize)
  const resizeFileColumnWithKeyboardRef = useRef(resizeFileColumnWithKeyboard)
  beginFileColumnResizeRef.current = beginFileColumnResize
  resizeFileColumnWithKeyboardRef.current = resizeFileColumnWithKeyboard

  const columns = useMemo<TableColumnsType<RemoteFileEntry>>(() => {
    const resizableHeader = (key: FileColumnKey) => ({
      resizeKey: key,
      resizeLabel: t('files.resizeColumn'),
      resizeValue: fileColumnWidths[key],
      resizeMinimum: minFileColumnWidths[key],
      resizeMaximum: maxFileColumnWidths[key],
      onResizeStart: (
        resizeKey: FileColumnKey,
        event: MouseEvent<HTMLSpanElement>,
      ) => beginFileColumnResizeRef.current(resizeKey, event),
      onResizeKeyDown: (
        resizeKey: FileColumnKey,
        event: KeyboardEvent<HTMLSpanElement>,
      ) => resizeFileColumnWithKeyboardRef.current(resizeKey, event),
    }) as ResizableFileHeaderCellProps
    const sortOrder = (key: FilesWorkspaceSortKey) => (
      workspaceViewState.sortState.key === key && workspaceViewState.sortState.direction
        ? workspaceViewState.sortState.direction === 'ascending'
          ? 'ascend'
          : 'descend'
        : null
    )

    return [
      {
        title: t('files.name'),
        dataIndex: 'name',
          className: 'files-table-name-cell',
        onCell: () => ({
          'data-files-name-cell': 'true',
        } as HTMLAttributes<HTMLTableCellElement> & { 'data-files-name-cell': string }),
        width: fileColumnWidths.name,
        onHeaderCell: () => resizableHeader('name'),
        sorter: true,
        sortDirections: ['ascend', 'descend'],
        sortOrder: sortOrder('name'),
        render: (_: unknown, entry: RemoteFileEntry) => {
          const fullName = entry.target ? `${entry.name} -> ${entry.target}` : entry.name
          const nameCopy = (
            <>
              <strong>{entry.name}</strong>
              {entry.target ? <small>{entry.target}</small> : null}
            </>
          )

          return (
            <span className={styles['file-name-cell']}>
              <span
                className={`${styles['file-kind-icon']} ${entry.kind === 'directory' ? styles['is-directory'] : ''}`}
                data-file-kind-icon
                data-files-entry-open
              >
                {entry.kind === 'directory' ? <Folder size={16} /> : <File size={16} />}
              </span>
              <Tooltip
                title={fullName}
                placement="topLeft"
                mouseEnterDelay={0.35}
                classNames={{ root: styles['file-name-tooltip'] }}
              >
                <span className={styles['file-name-copy']} data-files-entry-open>{nameCopy}</span>
              </Tooltip>
            </span>
          )
        },
      },
      {
        title: t('files.size'),
        dataIndex: 'size',
        width: fileColumnWidths.size,
        onHeaderCell: () => resizableHeader('size'),
        sorter: true,
        sortDirections: ['ascend', 'descend'],
        sortOrder: sortOrder('size'),
        responsive: ['md'],
        render: (value: number, entry: RemoteFileEntry) => entry.kind === 'directory' ? '-' : formatBytes(value),
      },
      {
        title: t('files.modified'),
        dataIndex: 'modified_at',
        width: fileColumnWidths.modified,
        onHeaderCell: () => resizableHeader('modified'),
        sorter: true,
        sortDirections: ['ascend', 'descend'],
        sortOrder: sortOrder('modifiedAt'),
        responsive: ['lg'],
        render: (value: string) => formatDate(value),
      },
      {
        title: t('files.permissions'),
        dataIndex: 'permissions',
        hidden: !showPermissionMetadata,
        width: fileColumnWidths.permissions,
        onHeaderCell: () => resizableHeader('permissions'),
        responsive: ['xl'],
        render: (value: string, entry: RemoteFileEntry) => entry.permission_octal || value || '-',
      },
      {
        key: 'spacer',
        title: '',
          className: styles['files-table-spacer-cell'],
        render: () => null,
      },
      {
        title: '',
        width: 40,
          className: styles['files-table-actions-cell'],
        render: (_: unknown, entry: RemoteFileEntry) => (
          <Dropdown
            disabled={!fileActionsEnabled}
            menu={fileRowMenuPropsRef.current(entry)}
            trigger={['click']}
            popupRender={renderFilesRowMenu}
            classNames={{ root: styles['files-row-menu'] }}
          >
            <Button
              type="text"
              className={styles['files-icon-button']}
              data-files-drag-block
              aria-label={t('files.actions')}
              icon={<MoreHorizontal size={16} />}
            />
          </Dropdown>
        ),
      },
    ]
  }, [
    fileColumnWidths,
    fileActionsEnabled,
    showPermissionMetadata,
    t,
    workspaceViewState.sortState.direction,
    workspaceViewState.sortState.key,
  ])

  const handleTableChange: TableProps<RemoteFileEntry>['onChange'] = (
    _pagination,
    _filters,
    sorter,
  ) => {
    const activeSorter = Array.isArray(sorter) ? sorter[0] : sorter
    const key = activeSorter?.field === 'size'
      ? 'size'
      : activeSorter?.field === 'modified_at'
        ? 'modifiedAt'
        : 'name'
    updateActiveWorkspaceView((current) => setFilesWorkspaceSortState(
      current,
      resolveFilesWorkspaceSortState(key, activeSorter?.order),
    ))
  }

  const findFileRow = useCallback((path: string) => (
    Array.from(
      filesTableShellRef.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? [],
    ).find((row) => row.dataset.rowKey === path)
  ), [])

  const focusFileRow = useCallback((path: string, index: number) => {
    fileTableRef.current?.scrollTo({ key: path, index })
    let attemptsRemaining = 3
    const focusRenderedRow = () => {
      const row = findFileRow(path)
      if (row) {
        row.scrollIntoView({ block: 'nearest' })
        row.focus({ preventScroll: true })
        return
      }
      attemptsRemaining -= 1
      if (attemptsRemaining > 0) {
        window.requestAnimationFrame(focusRenderedRow)
      }
    }
    window.requestAnimationFrame(focusRenderedRow)
  }, [findFileRow])

  const revealGlobalFileSearchResult = useCallback(async (
    source: GlobalFileSearchSource,
    path: string,
    signal: AbortSignal,
  ): Promise<GlobalFileSearchRevealResult> => {
    const normalizedPath = normalizeRemotePosixPath(path)
    if (!normalizedPath || signal.aborted) {
      return { status: 'cancelled' }
    }
    const requestSession = fileSessionsRef.current.find(
      (session) => session.id === source.fileSessionId,
    )
    if (
      activeFileSessionIdRef.current !== source.fileSessionId
      || requestSession?.status !== 'connected'
      || (requestSession.connection_generation ?? 0) !== source.connectionGeneration
      || closingFileSessionIdsRef.current.has(source.fileSessionId)
    ) {
      return { status: 'cancelled' }
    }

    searchRevealSequenceRef.current += 1
    const attemptId = searchRevealSequenceRef.current
    pendingSearchRevealRef.current = {
      attemptId,
      fileSessionId: source.fileSessionId,
      connectionGeneration: source.connectionGeneration,
      path: normalizedPath,
    }
    let targetPresent = false
    let loadError = ''
    const directory = parentPath(normalizedPath)
    const latestWorkspaceState = getFilesWorkspaceSessionState(
      workspaceStatesRef.current,
      requestSession.id,
      requestSession.current_path || '/',
    )
    const loaded = await loadDirectory(directory, {
      kind: normalizeRemotePath(latestWorkspaceState.committedPath) === directory
        ? 'refresh'
        : 'navigate',
      revealPath: normalizedPath,
      signal,
      quiet: true,
      onError: (description) => {
        loadError = description
      },
      onCommitted: (listing) => {
        targetPresent = listing.entries.some((candidate) => (
          normalizeRemotePosixPath(candidate.path) === normalizedPath
        ))
      },
    })
    const currentAttempt = pendingSearchRevealRef.current?.attemptId === attemptId
    if (signal.aborted || !currentAttempt) {
      if (currentAttempt) {
        pendingSearchRevealRef.current = null
      }
      return { status: 'cancelled' }
    }
    if (!loaded) {
      pendingSearchRevealRef.current = null
      return loadError
        ? { status: 'failed', description: loadError }
        : { status: 'cancelled' }
    }
    if (!targetPresent) {
      pendingSearchRevealRef.current = null
      return { status: 'missing' }
    }
    return { status: 'revealed' }
  }, [loadDirectory])

  useEffect(() => {
    const pending = pendingSearchRevealRef.current
    if (
      !pending
      || pending.fileSessionId !== activeFileSessionId
      || pending.connectionGeneration !== activeFileSessionConnectionGeneration
      || workspaceViewState.focusedPath !== pending.path
    ) {
      return
    }
    const index = entries.findIndex((entry) => entry.path === pending.path)
    if (index < 0) {
      return
    }
    pendingSearchRevealRef.current = null
    focusFileRow(pending.path, index)
  }, [
    activeFileSessionConnectionGeneration,
    activeFileSessionId,
    entries,
    focusFileRow,
    workspaceViewState.focusedPath,
  ])

  const copySelection = (mode: 'copy' | 'cut' | 'system') => {
    const paths = selectedPaths.length ? selectedPaths : activeEntry ? [activeEntry.path] : []
    if (mode !== 'system') return copySelected(mode, paths)
    if (!systemClipboard.available || !activeFileSession || !fileActionsEnabled || !paths.length) return 'fallthrough' as const
    void systemClipboard.copy(activeFileSession, paths)
    return 'handled' as const
  }
  const filesShortcutStateRef = useRef({
    loading,
    pasteFromClipboard,
    copySelection,
    fileActionsEnabled,
    entries,
    focusedPath: workspaceViewState.focusedPath,
    selectedPaths,
    orderedEntryPaths,
    updateActiveWorkspaceView,
    enterEntry,
    openRename,
    confirmDelete,
  })
  filesShortcutStateRef.current = {
    loading,
    pasteFromClipboard,
    copySelection,
    fileActionsEnabled,
    entries,
    focusedPath: workspaceViewState.focusedPath,
    selectedPaths,
    orderedEntryPaths,
    updateActiveWorkspaceView,
    enterEntry,
    openRename,
    confirmDelete,
  }

  useEffect(() => {
    const disposeContext = shortcutRuntime.pushContext({
      id: filesShortcutContextId,
      layer: 'focus',
      priority: 10,
      scopes: ['files.standalone', 'files.list'],
      isActive: () => {
        const shell = filesTableShellRef.current
        const activeElement = document.activeElement
        return Boolean(
          filesShortcutStateRef.current.fileActionsEnabled
          && shell
          && activeElement
          && shell.contains(activeElement),
        )
      },
    })
    const focusedEntry = () => {
      const current = filesShortcutStateRef.current
      return current.entries.find((entry) => entry.path === current.focusedPath)
        ?? current.entries[0]
        ?? null
    }
    const disposeHandlers = [
      shortcutRuntime.registerHandler(filesShortcutContextId, 'files.paste', () => { void filesShortcutStateRef.current.pasteFromClipboard(); return 'handled' }),
      shortcutRuntime.registerHandler(filesShortcutContextId, 'files.copy', () => filesShortcutStateRef.current.copySelection('copy')),
      shortcutRuntime.registerHandler(filesShortcutContextId, 'files.cut', () => filesShortcutStateRef.current.copySelection('cut')),
      ...(systemClipboard.visible ? [shortcutRuntime.registerHandler(filesShortcutContextId, 'files.copy_to_system', () => filesShortcutStateRef.current.copySelection('system'))] : []),
      shortcutRuntime.registerHandler(filesShortcutContextId, 'files.select_all', () => {
        const current = filesShortcutStateRef.current
        const entry = focusedEntry()
        if (!current.fileActionsEnabled || !entry || current.orderedEntryPaths.length === 0) {
          return 'fallthrough'
        }
        current.updateActiveWorkspaceView((view) => ({
          ...view,
          focusedPath: entry.path,
          selectedPaths: current.orderedEntryPaths,
          anchorPath: current.orderedEntryPaths[0] ?? null,
        }))
        return 'handled'
      }),
      shortcutRuntime.registerHandler(filesShortcutContextId, 'files.open_focused', () => {
        const current = filesShortcutStateRef.current
        const entry = focusedEntry()
        if (!current.fileActionsEnabled || !entry) return 'fallthrough'
        current.enterEntry(entry)
        return 'handled'
      }),
      shortcutRuntime.registerHandler(filesShortcutContextId, 'files.rename_focused', () => {
        const current = filesShortcutStateRef.current
        const entry = focusedEntry()
        if (!current.fileActionsEnabled || !entry) return 'fallthrough'
        current.openRename(entry)
        return 'handled'
      }),
      shortcutRuntime.registerHandler(filesShortcutContextId, 'files.delete_selection', () => {
        const current = filesShortcutStateRef.current
        if (current.loading || !current.selectedPaths.length || document.activeElement instanceof HTMLInputElement) return 'fallthrough'
        const visible = new Set(current.orderedEntryPaths)
        if (!current.selectedPaths.every(path => visible.has(path))) return 'fallthrough'
        return current.confirmDelete(current.selectedPaths) ? 'handled' : 'fallthrough'
      }),
    ]
    return () => {
      disposeHandlers.reverse().forEach((dispose) => dispose())
      disposeContext()
    }
  }, [filesShortcutContextId, shortcutRuntime, systemClipboard.visible])

  const handleFileTableKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!fileActionsEnabled) {
      return
    }
    const target = event.target
    const selectionCheckbox = target instanceof HTMLInputElement && target.type === 'checkbox'
      && target.closest('.ant-table-selection-column')
    if (
      !selectionCheckbox && target instanceof Element
      && target.closest(
        'button, input, textarea, select, a, .ant-table-thead, [contenteditable="true"], [role="checkbox"], [role="columnheader"], [role="menuitem"], [role="separator"]',
      )
    ) {
      return
    }
    const dispatchFileShortcut = () => {
      const result = shortcutRuntime.dispatch(event.nativeEvent, {
        adapterId: 'files-page',
        contextIds: [filesShortcutContextId],
        requiredBindingScope: selectionCheckbox ? 'files.list' : undefined,
        editable: false,
      })
      if (result.result === 'handled' || result.result === 'blocked') {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    // 勾选多行后焦点仍在复选框，保留原生空格选择，不触发打开、重命名或删除。
    if (selectionCheckbox) {
      if (event.key !== ' ' && event.key !== 'Enter' && (event.ctrlKey || event.metaKey)) dispatchFileShortcut()
      return
    }
    // 粘贴等目录级操作不依赖文件行；空目录也必须进入统一快捷键分发。
    if (entries.length === 0) {
      dispatchFileShortcut()
      return
    }
    const navigationKey = [
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ].includes(event.key)
    if (
      (navigationKey && (event.ctrlKey || event.metaKey || event.altKey))
      || (event.key === ' ' && (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey))
    ) {
      dispatchFileShortcut()
      return
    }
    const focusedIndex = entries.findIndex((entry) => entry.path === workspaceViewState.focusedPath)
    const activeIndex = focusedIndex >= 0 ? focusedIndex : 0
    let nextIndex: number | null = null
    if (event.key === 'ArrowUp') {
      nextIndex = focusedIndex < 0 ? 0 : Math.max(0, activeIndex - 1)
    } else if (event.key === 'ArrowDown') {
      nextIndex = focusedIndex < 0 ? 0 : Math.min(entries.length - 1, activeIndex + 1)
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = entries.length - 1
    } else if (event.key === 'PageUp') {
      nextIndex = Math.max(0, activeIndex - 10)
    } else if (event.key === 'PageDown') {
      nextIndex = Math.min(entries.length - 1, activeIndex + 10)
    }
    if (nextIndex !== null) {
      event.preventDefault()
      const entry = entries[nextIndex]
      if (!entry) {
        return
      }
      if (event.shiftKey) {
        selectEntry(entry, { shiftKey: true })
      } else {
        focusEntry(entry)
      }
      focusFileRow(entry.path, nextIndex)
      return
    }

    const entry = entries[activeIndex]
    if (!entry) {
      return
    }
    if (event.key === ' ') {
      event.preventDefault()
      selectEntry(entry, { ctrlKey: true })
    } else if (event.key === 'Escape') {
      event.preventDefault()
      updateActiveWorkspaceView(clearFilesWorkspaceSelection)
      setFileContextMenu(null)
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const row = findFileRow(entry.path)
      const rect = row?.getBoundingClientRect()
      selectEntry(entry, { contextMenu: true })
      setFileContextMenu({
        fileSessionId: activeFileSessionId,
        entry,
        x: rect?.left ?? event.currentTarget.getBoundingClientRect().left,
        y: rect?.bottom ?? event.currentTarget.getBoundingClientRect().top,
      })
    } else {
      dispatchFileShortcut()
    }
  }

  const updateBreadcrumbScrollState = useCallback((preserveEnd = false) => {
    const viewport = breadcrumbViewportRef.current
    if (!viewport) {
      return
    }
    const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth)
    if (preserveEnd && breadcrumbPinnedToEndRef.current) {
      viewport.scrollLeft = maxScrollLeft
    }
    const next = {
      canScrollLeft: viewport.scrollLeft > 1,
      canScrollRight: viewport.scrollLeft < maxScrollLeft - 1,
    }
    breadcrumbPinnedToEndRef.current = !next.canScrollRight
    setBreadcrumbScrollState((current) => (
      current.canScrollLeft === next.canScrollLeft
      && current.canScrollRight === next.canScrollRight
        ? current
        : next
    ))
  }, [])

  const scrollBreadcrumb = useCallback((direction: 'left' | 'right') => {
    const viewport = breadcrumbViewportRef.current
    if (!viewport) {
      return
    }
    viewport.scrollBy({
      left: direction === 'left' ? -Math.max(160, viewport.clientWidth * 0.62) : Math.max(160, viewport.clientWidth * 0.62),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [])

  const handleBreadcrumbWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    const viewport = breadcrumbViewportRef.current
    if (!viewport) {
      return
    }
    const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth)
    if (maxScrollLeft <= 1) {
      return
    }
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (!delta) {
      return
    }
    const nextScrollLeft = Math.max(0, Math.min(maxScrollLeft, viewport.scrollLeft + delta))
    if (Math.abs(nextScrollLeft - viewport.scrollLeft) <= 1) {
      return
    }
    event.preventDefault()
    viewport.scrollLeft = nextScrollLeft
    updateBreadcrumbScrollState()
  }, [updateBreadcrumbScrollState])

  useEffect(() => {
    const viewport = breadcrumbViewportRef.current
    if (!viewport || editingPath) {
      return undefined
    }
    breadcrumbPinnedToEndRef.current = true
    viewport.scrollLeft = viewport.scrollWidth
    updateBreadcrumbScrollState()
    const observer = new ResizeObserver(() => updateBreadcrumbScrollState(true))
    observer.observe(viewport)
    const breadcrumbList = viewport.querySelector<HTMLElement>('.ant-breadcrumb-ol')
    if (breadcrumbList) {
      observer.observe(breadcrumbList)
    }
    return () => observer.disconnect()
  }, [displayedPath, editingPath, updateBreadcrumbScrollState])

  useEffect(() => {
    const shell = filesTableShellRef.current
    if (!shell) {
      return undefined
    }
    const syncHeight = () => setTableViewportHeight(Math.max(160, shell.clientHeight - 38))
    const observer = new ResizeObserver(syncHeight)
    observer.observe(shell)
    syncHeight()
    return () => observer.disconnect()
  }, [activeFileSessionId, auxiliarySurface, sidePanelMode])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const scrollContainer = filesTableShellRef.current?.querySelector<HTMLElement>(
        '.ant-table-body, .ant-table-tbody-virtual-holder',
      )
      if (scrollContainer && Math.abs(scrollContainer.scrollTop - workspaceScrollTopRef.current) > 1) {
        scrollContainer.scrollTop = workspaceScrollTopRef.current
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeFileSessionId, tableViewportHeight, workspaceViewState.listing])

  useEffect(() => {
    const scrollContainer = filesTableShellRef.current?.querySelector<HTMLElement>(
      '.ant-table-tbody-virtual-holder, .ant-table-body',
    )
    if (!scrollContainer) {
      return undefined
    }
    let commitTimer: number | undefined
    let pendingScrollTop: number | null = null
    const commitScrollTop = () => {
      commitTimer = undefined
      if (pendingScrollTop === null) {
        return
      }
      const scrollTop = pendingScrollTop
      pendingScrollTop = null
      updateActiveWorkspaceView((current) => setFilesWorkspaceScrollTop(
        current,
        scrollTop,
      ))
    }
    const handleScroll = () => {
      const scrollTop = scrollContainer.scrollTop
      workspaceScrollTopRef.current = scrollTop
      pendingScrollTop = scrollTop
      if (commitTimer !== undefined) {
        window.clearTimeout(commitTimer)
      }
      // 连续滚动期间只更新轻量引用，停顿后再提交会话缓存，避免表格逐像素重渲染。
      commitTimer = window.setTimeout(commitScrollTop, 100)
    }
    scrollContainer.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      scrollContainer.removeEventListener('scroll', handleScroll)
      if (commitTimer !== undefined) {
        window.clearTimeout(commitTimer)
      }
      commitScrollTop()
    }
  }, [activeFileSessionId, updateActiveWorkspaceView, workspaceViewState.listing])

  const navigateHistory = (direction: 'back' | 'forward') => {
    const target = getFilesWorkspaceHistoryTarget(workspaceViewState, direction)
    if (!target) {
      return
    }
    void loadDirectory(target.path, {
      historyMode: 'traverse',
      historyIndex: target.historyIndex,
    })
  }

  const beginPathEdit = () => {
    setPathInput(displayedPath)
    setEditingPath(true)
    window.requestAnimationFrame(() => {
      pathInputRef.current?.focus()
      pathInputRef.current?.select()
    })
  }

  const cancelPathEdit = () => {
    setPathInput(currentPath)
    setEditingPath(false)
  }

  const submitPathEdit = () => {
    setEditingPath(false)
    void loadDirectory(pathInput)
  }

  const scopedTransfers = useMemo(
    () => transferScope === 'all'
      ? transfers
      : activeFileSessionId
        ? transfers.filter((task) => isTransferRelatedToFileSession(task, activeFileSessionId))
        : [],
    [activeFileSessionId, transferScope, transfers],
  )
  const scopedPendingOperations = useMemo(
    () => transferScope === 'all'
      ? pendingTransferOperations
      : activeFileSessionId
        ? pendingTransferOperations.filter((operation) => operation.fileSessionId === activeFileSessionId)
        : [],
    [activeFileSessionId, pendingTransferOperations, transferScope],
  )
  const activeTransfers = useMemo(
    () => transfers.filter(isFilesTransferActive),
    [transfers],
  )
  const pendingRunningOperations = useMemo(
    () => pendingTransferOperations.filter((operation) => operation.status === 'running'),
    [pendingTransferOperations],
  )
  const activeTransferCount = activeTransfers.length + pendingRunningOperations.length
  const currentSessionActiveTransferCount = useMemo(() => {
    if (!activeFileSessionId) {
      return 0
    }
    return transfers.filter((task) => (
      isTransferRelatedToFileSession(task, activeFileSessionId) && isFilesTransferActive(task)
    )).length + pendingTransferOperations.filter((operation) => (
      operation.fileSessionId === activeFileSessionId && operation.status === 'running'
    )).length
  }, [activeFileSessionId, pendingTransferOperations, transfers])
  const activeTransferredBytes = activeTransfers.reduce(
    (total, task) => total + Math.max(0, task.transferred_bytes),
    0,
  )
  const activeTotalBytes = activeTransfers.reduce(
    (total, task) => total + Math.max(0, task.total_bytes),
    0,
  )
  const activeTransferSpeed = activeTransfers.reduce(
    (total, task) => total + transferSpeed(task),
    0,
  )
  const activeTransferProgress = activeTotalBytes > 0
    ? Math.min(100, Math.max(0, (activeTransferredBytes / activeTotalBytes) * 100))
    : activeTransfers.length > 0
      ? 0
      : 100
  const backTarget = getFilesWorkspaceHistoryTarget(workspaceViewState, 'back')
  const forwardTarget = getFilesWorkspaceHistoryTarget(workspaceViewState, 'forward')
  const directoryNavigationBusy = workspaceViewState.directoryStatus === 'navigating'
    || workspaceViewState.directoryStatus === 'refreshing'
  const directoryHasInlineError = workspaceViewState.directoryStatus === 'failed'
    && Boolean(workspaceViewState.listing)
  const directoryStatusMessage = directoryNavigationBusy
    ? workspaceViewState.directoryStatus === 'navigating'
      ? t('files.loadingDirectory', { path: displayedPath })
      : t('files.refreshingDirectory')
    : directoryHasInlineError
      ? workspaceViewState.error || t('files.directoryReadFailed')
      : ''
  const connectionStatusKey = activeFileSessionClosing
    ? 'closing'
    : activeFileSession?.status ?? 'closed'
  const moreActions: MenuProps = {
    items: [
      {
        key: 'upload-folder',
        icon: <Folder size={14} aria-hidden="true" />,
        label: t('files.uploadFolder'),
        disabled: actionDisabled || !operationCapabilities.receive,
      },
      ...directoryMount.items,
    ],
    onClick: ({ key }) => {
      if (key === 'upload-folder') {
        void pickFolder()
      }
    },
  }
  const selectionMoreActions: MenuProps = {
    items: [
      ...(operationCapabilities.batchRename ? [{
        key: 'advanced-rename',
        icon: <ListRestart size={14} aria-hidden="true" />,
        label: t('files.advancedRename.action'),
        disabled: !fileActionsEnabled || selectedPaths.length === 0,
      }] : []),
      ...(operationCapabilities.permissions ? [{
        key: 'permissions',
        icon: <ShieldCheck size={14} aria-hidden="true" />,
        label: t('files.editPermissions'),
        disabled: !fileActionsEnabled || selectedPaths.length !== 1,
      }] : []),
    ],
    onClick: ({ key }) => {
      if (key === 'advanced-rename') {
        openAdvancedRename()
      } else if (key === 'permissions') {
        openPermissions()
      }
    },
  }

  const runTransferAction = async (
    id: string,
    action: () => Promise<void>,
    notifyActionError = true,
  ) => {
    if (!beginPendingTransferAction(id)) {
      return false
    }
    try {
      await action()
      return true
    } catch (actionError) {
      if (notifyActionError) {
        notifyError(actionError)
      }
      return false
    } finally {
      endPendingTransferAction(id)
    }
  }

  return (
    <section
      ref={filesPageRef}
      className={[
        styles.root,
        styles['files-page'],
        styles['files-workspace-page'],
        inspectorOpen ? 'has-inspector' : '',
        transfersOpen ? 'has-transfer-dock' : '',
        bookmarksExpanded ? styles['has-bookmarks-sidebar'] : '',
        localConsoleOpen ? 'has-local-download-console' : '',
        dragActive ? styles['is-dragging'] : '',
        remoteMoveDrag ? styles['is-moving'] : '',
      ].filter(Boolean).join(' ')}
      onMouseDown={handleFilePageMouseDown}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDragEnd={resetDragState}
      onDrop={(event) => void onDrop(event)}
    >
      <main className={styles['files-main-panel']} data-tour="files-workspace">
        <div className={`files-session-toolbar ${styles['terminal-toolbar']} terminal-toolbar`}>
          <FileSessionTabs
            sessions={data.fileSessions}
            hosts={[...(data.hostAssets ?? []), ...data.hosts]}
            localHostId={data.localHostId}
            profiles={data.fileAccessProfiles}
            sshAccessProfiles={data.sshAccessProfiles}
            activeId={activeFileSessionId}
            closingIds={closingFileSessionIdSet}
            getHostIconUrl={getHostIconUrl}
            getPath={(session) => normalizeRemotePath(workspaceStatesRef.current[session.id]?.committedPath || session.current_path || '/')}
            onConnect={onConnectFileSession}
            onClose={closeFileSessionTab}
            onRestart={async (session, initialPath) => {
              cancelRecoveryForFileSession(session.id)
              return onRestartFileSession(session, initialPath)
            }}
            onSelect={onSelectFileSession}
            onAuxClose={closeFileSessionFromTab}
            onOpenLauncher={onOpenFileSessionLauncher}
            getAgentConnectionReferenceSnapshot={getAgentConnectionReferenceSnapshot}
            onReferenceAgentConnection={onReferenceAgentConnection}
          />
        </div>

        <div className={styles['files-location-bar']} role="toolbar" aria-label={t('files.pathNavigation')}>
          <div className={styles['files-navigation-cluster']}>
            <div className={styles['files-history-actions']}>
              <Tooltip title={t('files.back')}>
                <Button
                  type="text"
                  className={styles['files-navigation-button']}
                  aria-label={t('files.back')}
                  disabled={navigationDisabled || !backTarget}
                  icon={<ArrowLeft size={15} aria-hidden="true" />}
                  onClick={() => navigateHistory('back')}
                />
              </Tooltip>
              <Tooltip title={t('files.forward')}>
                <Button
                  type="text"
                  className={styles['files-navigation-button']}
                  aria-label={t('files.forward')}
                  disabled={navigationDisabled || !forwardTarget}
                  icon={<ArrowRight size={15} aria-hidden="true" />}
                  onClick={() => navigateHistory('forward')}
                />
              </Tooltip>
            </div>
              <span className={styles['files-navigation-divider']} aria-hidden="true" />
            <Tooltip title={t('files.parent')}>
              <Button
                type="text"
                className={styles['files-navigation-button']}
                aria-label={t('files.parent')}
                disabled={navigationDisabled || displayedPath === '/'}
                icon={<ArrowUp size={15} aria-hidden="true" />}
                onClick={() => void loadDirectory(parentPath(displayedPath))}
              />
            </Tooltip>
          </div>

          <div
            className={[
              styles['files-path-control'],
              editingPath ? 'is-editing' : '',
              directoryNavigationBusy ? styles['is-busy'] : '',
              directoryHasInlineError ? styles['is-error'] : '',
            ].filter(Boolean).join(' ')}
            aria-busy={directoryNavigationBusy}
          >
            {editingPath ? (
              <Input
                ref={pathInputRef}
                id="files-path-input"
                name="files-path-input"
                value={pathInput}
                disabled={!fileSessionConnected}
                aria-label={t('files.path')}
                onChange={(event) => setPathInput(event.target.value)}
                onBlur={cancelPathEdit}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    submitPathEdit()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    cancelPathEdit()
                  }
                }}
              />
            ) : (
              <div className={[
                styles['files-breadcrumb-shell'],
                breadcrumbScrollState.canScrollLeft ? 'has-left-overflow' : '',
                breadcrumbScrollState.canScrollRight ? 'has-right-overflow' : '',
              ].filter(Boolean).join(' ')}>
                <span className={`${styles['files-breadcrumb-scroll-slot']} is-left`}>
                  {breadcrumbScrollState.canScrollLeft ? (
                    <Tooltip title={t('files.scrollPathLeft')}>
                      <Button
                        type="text"
                        className={styles['files-breadcrumb-scroll']}
                        aria-label={t('files.scrollPathLeft')}
                        icon={<ArrowLeft size={13} aria-hidden="true" />}
                        onClick={() => scrollBreadcrumb('left')}
                      />
                    </Tooltip>
                  ) : null}
                </span>
                <div
                  ref={breadcrumbViewportRef}
                  className={styles['files-breadcrumb-viewport']}
                  onScroll={() => updateBreadcrumbScrollState()}
                  onWheel={handleBreadcrumbWheel}
                >
                  <PathTrail
                    path={displayedPath}
                    ariaLabel={t('files.pathNavigation')}
                    rootLabel={t('files.rootDirectory')}
                    dropTargetPath={remoteMoveTargetPath ?? dropTargetDirectoryPath}
                    disabled={navigationDisabled}
                    onNavigate={(path) => void loadDirectory(path)}
                    onDragOver={onBreadcrumbDragOver}
                    onDragLeave={onBreadcrumbDragLeave}
                    onDrop={onBreadcrumbDrop}
                  />
                </div>
                <span className={`${styles['files-breadcrumb-scroll-slot']} is-right`}>
                  {breadcrumbScrollState.canScrollRight ? (
                    <Tooltip title={t('files.scrollPathRight')}>
                      <Button
                        type="text"
                        className={styles['files-breadcrumb-scroll']}
                        aria-label={t('files.scrollPathRight')}
                        icon={<ArrowRight size={13} aria-hidden="true" />}
                        onClick={() => scrollBreadcrumb('right')}
                      />
                    </Tooltip>
                  ) : null}
                </span>
              </div>
            )}
            <div className={styles['files-path-actions']}>
              {editingPath ? (
                <>
                  <Tooltip title={t('app.confirm')}>
                    <Button
                      type="text"
                      className={`${styles['files-path-action']} ${styles['is-confirm']}`}
                      aria-label={t('app.confirm')}
                      disabled={!fileSessionConnected}
                      icon={<Check size={14} aria-hidden="true" />}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={submitPathEdit}
                    />
                  </Tooltip>
                  <Tooltip title={t('app.cancel')}>
                    <Button
                      type="text"
                      className={styles['files-path-action']}
                      aria-label={t('app.cancel')}
                      icon={<X size={14} aria-hidden="true" />}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={cancelPathEdit}
                    />
                  </Tooltip>
                </>
              ) : (
                <>
                  <Tooltip
                    title={directoryHasInlineError
                      ? `${directoryStatusMessage} · ${t('app.retry')}`
                      : t('app.reload')}
                  >
                    <Button
                      type="text"
                      className={`${styles['files-path-action']} ${directoryHasInlineError ? styles['is-error'] : ''}`}
                      aria-label={directoryHasInlineError ? t('app.retry') : t('app.reload')}
                      disabled={navigationDisabled}
                      icon={directoryHasInlineError
                        ? <XCircle size={14} aria-hidden="true" />
                        : (
                            <RefreshCw
                              className={directoryNavigationBusy ? `${uiStyles['is-spinning']} is-spinning` : ''}
                              size={14}
                              aria-hidden="true"
                            />
                          )}
                      onClick={directoryHasInlineError
                        ? retryDirectoryRequest
                        : () => void loadDirectory(currentPath, { kind: 'refresh' })}
                    />
                  </Tooltip>
                  <Tooltip title={t('files.editPath')}>
                    <Button
                      type="text"
                      className={styles['files-path-action']}
                      aria-label={t('files.editPath')}
                      disabled={navigationDisabled}
                      icon={<Pencil size={14} aria-hidden="true" />}
                      onClick={beginPathEdit}
                    />
                  </Tooltip>
                  {operationCapabilities.search ? <Tooltip title={t('files.globalSearch.action')}>
                    <Button
                      type="text"
                      className={styles['files-path-action']}
                      aria-label={t('files.globalSearch.action')}
                      disabled={!fileSessionConnected || !operationCapabilities.search}
                      icon={<FolderSearch2 size={14} aria-hidden="true" />}
                      onClick={() => {
                        if (!activeFileSession) {
                          return
                        }
                        const source: GlobalFileSearchSource = {
                          fileSessionId: activeFileSession.id,
                          connectionGeneration: activeFileSession.connection_generation ?? 0,
                          hostName: activeFileSessionHostName ?? shortId(activeFileSession.id),
                          currentPath,
                        }
                        globalFileSearchRuntime.openSearch({
                          ownerId: globalFileSearchOwnerId,
                          source,
                          onReveal: (path, signal) => (
                            revealGlobalFileSearchResult(source, path, signal)
                          ),
                        })
                      }}
                    />
                  </Tooltip> : null}
                </>
              )}
              <span className={styles['files-path-action-divider']} aria-hidden="true" />
              {activeFileSession?.file_access_profile_id ? (
                <RelatedNotesButton
                  target={{ kind: 'file_profile', id: activeFileSession.file_access_profile_id }}
                  className={styles['files-path-action']}
                />
              ) : null}
              <Tooltip title={t(
                bookmarkRailExpanded
                  ? 'files.collapseBookmarkRail'
                  : 'files.expandBookmarkRail',
              )}>
                <Button
                  type="text"
                  className={[
                    styles['files-path-action'],
                    styles['is-bookmark-rail-toggle'],
                    bookmarkRailExpanded ? styles['is-active'] : '',
                  ].filter(Boolean).join(' ')}
                  aria-label={t(
                    bookmarkRailExpanded
                      ? 'files.collapseBookmarkRail'
                      : 'files.expandBookmarkRail',
                  )}
                  aria-controls="files-bookmark-rail"
                  aria-expanded={bookmarkRailExpanded}
                  data-tour="files-bookmarks"
                  icon={<Bookmark size={14} aria-hidden="true" />}
                  onClick={toggleBookmarkRail}
                />
              </Tooltip>
            </div>
            {directoryNavigationBusy ? <span className={styles['files-path-progress']} aria-hidden="true" /> : null}
            {directoryStatusMessage ? (
              <span
                className={styles['files-directory-live-status']}
                role={directoryHasInlineError ? 'alert' : 'status'}
                aria-live={directoryHasInlineError ? 'assertive' : 'polite'}
              >
                {directoryStatusMessage}
              </span>
            ) : null}
          </div>
        </div>

        <div
          id="files-bookmark-rail"
          className={`${styles['files-bookmark-rail-region']} ${bookmarkRailExpanded ? 'is-expanded' : styles['is-collapsed']}`}
          aria-hidden={!bookmarkRailExpanded}
          inert={!bookmarkRailExpanded}
        >
          <div className={styles['files-bookmark-rail-region-content']}>
            <FileBookmarksRail
              ref={bookmarkRailToggleRef}
              bookmarks={data.fileBookmarks}
              groups={data.fileBookmarkGroups}
              currentPath={currentPath}
              connected={fileSessionConnected}
              expanded={bookmarksExpanded}
              mutationPending={bookmarkMutationPending}
              navigationKey={`${activeFileSessionId}:${activeFileSession?.connection_generation ?? 0}`}
              panelId="files-bookmarks-workbench"
              onNavigate={loadBookmarkDirectory}
              onCreateBookmark={createFileBookmark}
              onExpandedChange={(expanded) => {
                if (expanded) {
                  openBookmarksWorkbench()
                } else {
                  closeBookmarksWorkbench()
                }
              }}
            />
          </div>
        </div>

        <div className={`${styles['files-command-bar']} ${selectedPaths.length > 0 ? 'has-selection' : ''}`}>
          <div className={styles['files-command-primary']}>
            {selectedPaths.length > 0 ? (
              <>
                <span className={styles['files-selection-summary']}>
                  {t('files.selectedCount', { count: selectedPaths.length })}
                </span>
                {systemClipboard.visible && (
                  <Button
                    type="text"
                    className={styles['files-command-button']}
                    title={systemClipboard.available ? undefined : t(systemClipboardReasonKey(systemClipboard.reason))}
                    disabled={!systemClipboard.available || systemClipboard.cancelling || !fileActionsEnabled || systemClipboard.state.phase === 'preparing'}
                    icon={<Copy size={15} />}
                    onClick={() => copySelection('system')}
                  >
                    {t('files.systemClipboard.copy')}
                  </Button>
                )}
                <Button
                  type="text"
                  className={styles['files-command-button']}
                  disabled={!fileActionsEnabled || !operationCapabilities.transfer}
                  icon={<Copy size={15} aria-hidden="true" />}
                  onClick={() => copySelected('copy')}
                >
                  {t('files.copy')}
                </Button>
                <Button
                  type="text"
                  className={styles['files-command-button']}
                  disabled={!fileActionsEnabled || !operationCapabilities.rename}
                  icon={<Scissors size={15} aria-hidden="true" />}
                  onClick={() => copySelected('cut')}
                >
                  {t('files.cut')}
                </Button>
                <Button
                  type="text"
                  className={styles['files-command-button']}
                  disabled={!fileActionsEnabled || !operationCapabilities.rename || selectedPaths.length !== 1}
                  icon={<Pencil size={15} aria-hidden="true" />}
                  onClick={() => openRename()}
                >
                  {t('files.rename')}
                </Button>
                {operationCapabilities.batchRename ? <Button
                  type="text"
                  className={`${styles['files-command-button']} ${styles['is-low-priority']}`}
                  disabled={!fileActionsEnabled || !operationCapabilities.batchRename}
                  icon={<ListRestart size={15} aria-hidden="true" />}
                  onClick={() => openAdvancedRename()}
                >
                  {t('files.advancedRename.action')}
                </Button> : null}
                {operationCapabilities.permissions ? <Button
                  type="text"
                  className={`${styles['files-command-button']} ${styles['is-low-priority']}`}
                  disabled={!fileActionsEnabled || !operationCapabilities.permissions || selectedPaths.length !== 1}
                  icon={<ShieldCheck size={15} aria-hidden="true" />}
                  onClick={() => openPermissions()}
                >
                  {t('files.editPermissions')}
                </Button> : null}
                {selectionMoreActions.items?.length ? <Dropdown
                  menu={selectionMoreActions}
                  trigger={['click']}
                  popupRender={renderFilesRowMenu}
                  classNames={{ root: styles['files-row-menu'] }}
                >
                  <Button
                    type="text"
                    className={`${styles['files-chrome-button']} ${styles['files-selection-more']}`}
                    disabled={!fileActionsEnabled}
                    aria-label={t('files.actions')}
                    icon={<MoreHorizontal size={16} aria-hidden="true" />}
                  />
                </Dropdown> : null}
              </>
            ) : (
              <>
                <Button
                  type="primary"
                  className={styles['files-upload-button']}
                  disabled={actionDisabled || !operationCapabilities.receive}
                  icon={<Upload size={16} aria-hidden="true" />}
                  onClick={() => void pickFiles()}
                >
                  {t('files.uploadFiles')}
                </Button>
                <Button
                  type="text"
                  className={styles['files-command-button']}
                  disabled={actionDisabled || !operationCapabilities.create}
                  icon={<FolderPlus size={15} aria-hidden="true" />}
                  onClick={openCreateDirectory}
                >
                  {t('files.newFolder')}
                </Button>
                <Button
                  type="text"
                  className={`${styles['files-command-button']} ${styles['is-low-priority']}`}
                  disabled={actionDisabled || !operationCapabilities.receive}
                  icon={<Clipboard size={15} aria-hidden="true" />}
                  onClick={() => void pasteFromClipboard()}
                  loading={pastePending}
                >
                  {t('files.paste')}
                </Button>
                <Dropdown
                  menu={moreActions}
                  trigger={['click']}
                  popupRender={renderFilesRowMenu}
                  classNames={{ root: styles['files-row-menu'] }}
                >
                  <Button
                    type="text"
                    className={styles['files-chrome-button']}
                    disabled={actionDisabled}
                    aria-label={t('files.actions')}
                    icon={<MoreHorizontal size={16} aria-hidden="true" />}
                  />
                </Dropdown>
              </>
            )}
          </div>
          <div className={styles['files-command-secondary']}>
            {selectedPaths.length > 0 ? (
              <>
                <Button
                  type="text"
                  danger
                  className={`${styles['files-command-button']} ${styles['files-delete-command']}`}
                  disabled={!fileActionsEnabled || !operationCapabilities.remove}
                  icon={<Trash2 size={15} aria-hidden="true" />}
                  onClick={() => confirmDelete()}
                >
                  {t('app.delete')}
                </Button>
                <span className={styles['files-command-divider']} aria-hidden="true" />
              </>
            ) : null}
            <div className={styles['files-view-actions']} role="group" aria-label={t('files.workspacePanels')}>
              <Tooltip title={t('files.details')}>
                <PanelToggleButton
                  ref={inspectorToggleRef}
                  side="right"
                  expanded={inspectorOpen}
                  iconSize={16}
                  className={styles['files-panel-toggle']}
                  aria-label={t('files.details')}
                  aria-pressed={inspectorOpen}
                  onClick={() => {
                    if (inspectorOpen) {
                      closeInspector()
                      return
                    }
                    openInspector()
                  }}
                >
                  <span className={styles['files-workspace-toggle-label']}>{t('files.details')}</span>
                </PanelToggleButton>
              </Tooltip>
              <Tooltip title={t('files.transfers')}>
                <Button
                  ref={transferToggleRef}
                  type="text"
                  className={`${styles['files-workspace-toggle']} ${styles['files-transfer-toggle']} ${transfersOpen ? styles['is-active'] : ''}`}
                  disabled={localDownloadOperationActive}
                  aria-label={t('files.transfers')}
                  aria-pressed={transfersOpen}
                  aria-controls="files-bottom-drawer"
                  aria-expanded={transfersOpen}
                  icon={<Activity size={15} aria-hidden="true" />}
                  onClick={() => {
                    if (localDownloadOperationSourcesRef.current.size > 0) {
                      return
                    }
                    lastTransferTriggerRef.current = transferToggleRef.current
                    if (transfersOpen && transferScope === 'session') {
                      closeTransfers()
                    } else {
                      openSessionTransfers()
                    }
                  }}
                >
                  <span className={styles['files-workspace-toggle-label']}>{t('files.transfers')}</span>
                  {currentSessionActiveTransferCount > 0 ? (
                    <span className={styles['files-workspace-toggle-count']}>{currentSessionActiveTransferCount}</span>
                  ) : null}
                </Button>
              </Tooltip>
            </div>
          </div>
        </div>

        <div className={styles['files-canvas-row']}>
          <div
            ref={filesTableShellRef}
            data-tour={directoryMount.items.length ? 'files-mount-directory' : undefined}
            onContextMenu={event => {
              if (event.defaultPrevented || !directoryMount.items.length || (event.target as HTMLElement).closest('button, input, thead, [data-row-key]')) return
              event.preventDefault()
              setFileContextMenu({ fileSessionId: activeFileSessionId, directory: currentPath, x: event.clientX, y: event.clientY })
            }}
            className={styles['files-table-shell']}
            data-shortcut-adapter="files-page"
            tabIndex={activeFileSession ? 0 : -1}
            onPointerDown={() => {
              if (bookmarksExpanded && window.innerWidth < 1280) {
                closeBookmarksWorkbench('pointer')
              }
            }}
            onKeyDown={handleFileTableKeyDown}
          >
            {!activeFileSession ? (
              <ConnectionEmptyState
                icon={<Folder size={20} aria-hidden="true" />}
                title={t('files.emptySessionTitle')}
                description={t('files.noFileSessionHint')}
                onConnect={onOpenFileSessionLauncher}
              />
            ) : activeFileSession.status !== 'connected' && !activeFileSessionHasCachedDirectory ? (
              <FileSessionProgress
                fileSession={activeFileSession}
                proxyRoute={activeFileSessionHost?.proxy_id
                  ? activeFileSessionHost.jump_host_id
                    ? 'jump'
                    : 'target'
                  : null}
                closing={activeFileSessionClosing}
                recovering={Boolean(activeFileSessionRecovery)}
                onRecover={recoverFileSession}
              />
            ) : (
              workspaceViewState.directoryStatus === 'initial_loading'
              || initialDirectoryLoading
            ) && !workspaceViewState.listing ? (
              <FilesDirectorySkeleton label={t('files.loadingDirectory')} />
            ) : workspaceViewState.directoryStatus === 'failed' && !workspaceViewState.listing ? (
              <div className={`${styles['files-workspace-empty']} ${styles['is-error']}`} role="alert">
                <span className={styles['files-workspace-empty-icon']}>
                  <XCircle size={28} aria-hidden="true" />
                </span>
                <strong>{t('files.directoryReadFailed')}</strong>
                <p>{workspaceViewState.error || t('app.error')}</p>
                <Button
                  className={`${uiStyles['secondary-button']} secondary-button`}
                  disabled={!fileSessionConnected}
                  icon={<RefreshCw size={15} aria-hidden="true" />}
                  onClick={retryDirectoryRequest}
                >
                  {t('app.retry')}
                </Button>
              </div>
            ) : (
              <>
                <Table
                  ref={fileTableRef}
                  rowKey="path"
                  columns={columns}
                  dataSource={entries}
                  pagination={false}
                  virtual={entries.length >= filesWorkspaceVirtualThreshold}
                  components={{ header: { cell: ResizableFileHeaderCell } }}
                  scroll={{
                    x: fileTableScrollWidth,
                    y: tableViewportHeight,
                  }}
                  size="small"
                  tableLayout="fixed"
                  className={`${styles['files-table']} ${entries.length === 0 ? styles['is-empty'] : ''}`}
                  onChange={handleTableChange}
                  rowSelection={{
                    columnWidth: 38,
                    selectedRowKeys: selectedPaths,
                    getCheckboxProps: () => ({ disabled: !fileActionsEnabled }),
                    onChange: (keys) => {
                      if (!fileActionsEnabled) {
                        return
                      }
                      const paths = keys.map(String)
                      updateActiveWorkspaceView((current) => ({
                        ...current,
                        selectedPaths: paths,
                        focusedPath: paths[paths.length - 1] ?? current.focusedPath,
                        anchorPath: paths[paths.length - 1] ?? null,
                      }))
                    },
                  }}
                  rowClassName={(entry) => [
                    styles['files-table-row'],
                    entry.kind === 'directory' ? styles['is-directory'] : '',
                    workspaceViewState.focusedPath === entry.path ? 'is-focused' : '',
                    dropTargetDirectoryPath === entry.path || remoteMoveTargetPath === entry.path ? styles['is-drop-target'] : '',
                    remoteMoveTargetPath === entry.path ? styles['is-move-target'] : '',
                    remoteMoveDrag?.paths.includes(entry.path) ? styles['is-being-dragged'] : '',
                  ].filter(Boolean).join(' ')}
                  onRow={(entry) => ({
                    'data-files-table-row': '',
                    'data-files-entry-kind': entry.kind,
                    tabIndex: workspaceViewState.focusedPath === entry.path ? 0 : -1,
                    draggable: fileActionsEnabled && !loading,
                    onFocus: () => focusEntry(entry),
                    onClick: (event) => {
                      const target = event.target instanceof Element ? event.target : null
                      if (
                        target?.closest(
                          '.ant-checkbox, .ant-checkbox-wrapper, button, a, input, '
                          + '[role="button"], [role="menuitem"], [contenteditable="true"]',
                        )
                      ) {
                        return
                      }
                      if (
                        entry.kind === 'directory'
                        && target?.closest('[data-files-entry-open]')
                      ) {
                        enterEntry(entry)
                        return
                      }
                      if (fileActionsEnabled) {
                        selectEntry(entry, {
                          ctrlKey: event.ctrlKey,
                          metaKey: event.metaKey,
                          shiftKey: event.shiftKey,
                        })
                        const opensInspector = (
                          target?.closest('[data-files-name-cell]')
                          && !target.closest('[data-files-entry-open]')
                        )
                        if (
                          opensInspector
                          && !event.ctrlKey
                          && !event.metaKey
                          && !event.shiftKey
                        ) {
                          openInspector()
                        }
                      }
                    },
                    onDoubleClick: () => enterEntry(entry),
                    onContextMenu: (event) => {
                      event.preventDefault()
                      if (!fileActionsEnabled || loading) {
                        return
                      }
                      selectEntry(entry, { contextMenu: true })
                      setFileContextMenu({
                        fileSessionId: activeFileSessionId,
                        entry,
                        x: event.clientX,
                        y: event.clientY,
                      })
                    },
                    onDragStart: (event) => startRemoteMoveDrag(entry, event),
                    onDragOver: (event) => updateRemoteMoveTarget(entry, event),
                    onDragLeave: (event) => leaveRemoteMoveTarget(entry, event),
                    onDrop: (event) => void dropRemoteMoveTarget(entry, event),
                    onDragEnd: resetDragState,
                  })}
                  locale={{
                    emptyText: (
                      <EmptyState
                        title={t('files.emptyDirectory')}
                        description={t('files.emptyDirectoryHint')}
                      />
                    ),
                  }}
                />
                {!fileSessionConnected ? (
                  <FileSessionCachedDirectoryOverlay
                    fileSession={activeFileSession}
                    closing={activeFileSessionClosing}
                    recovering={Boolean(activeFileSessionRecovery)}
                    onRecover={recoverFileSession}
                  />
                ) : null}
              </>
            )}
            {fileContextMenu?.fileSessionId === activeFileSessionId && fileActionsEnabled && (fileContextMenu.entry || fileContextMenu.directory === currentPath && directoryMount.items.length > 0) ? (
              <Dropdown
                open
                trigger={[]}
                placement="bottomLeft"
                menu={fileContextMenu.entry ? fileRowMenuProps(fileContextMenu.entry) : { items: directoryMount.items, onClick: () => setFileContextMenu(null) }}
                popupRender={renderFilesRowMenu}
                classNames={{ root: styles['files-row-menu'] }}
                onOpenChange={(open) => {
                  if (!open) {
                    setFileContextMenu(null)
                  }
                }}
              >
                <span
                  className={styles['files-context-menu-anchor']}
                  style={{ left: fileContextMenu.x, top: fileContextMenu.y }}
                />
              </Dropdown>
            ) : null}
          </div>

          {sidePanelMode !== 'none' ? (
            <FilesSidePanel
              ref={sidePanelRef}
              id={sidePanelMode === 'bookmarks'
                ? 'files-bookmarks-workbench'
                : 'files-details-panel'}
              mode={sidePanelMode}
              width={layoutPreferences.sidePanelWidth}
              ariaLabel={sidePanelMode === 'bookmarks'
                ? t('files.bookmarkPanelLabel')
                : t('files.details')}
              resizeLabel={t('files.resizeSidePanel')}
              closeOnEscape={sidePanelMode === 'details'}
              onWidthChange={(width) => {
                setLayoutPreferences((current) => ({
                  ...current,
                  sidePanelWidth: width,
                }))
              }}
              onRequestClose={sidePanelMode === 'bookmarks'
                ? () => closeBookmarksWorkbench('dismiss')
                : closeInspector}
            >
              {sidePanelMode === 'bookmarks' ? (
                <FileBookmarksSidebar
                  bookmarks={data.fileBookmarks}
                  groups={data.fileBookmarkGroups}
                  currentPath={currentPath}
                  connected={fileSessionConnected}
                  open
                  mutationPending={bookmarkMutationPending}
                  navigationKey={`${activeFileSessionId}:${activeFileSession?.connection_generation ?? 0}`}
                  panelId="files-bookmarks-workbench"
                  onNavigate={loadBookmarkDirectory}
                  onCreateBookmark={createFileBookmark}
                  onUpdateBookmark={updateFileBookmark}
                  onDeleteBookmark={deleteFileBookmark}
                  onReorderBookmarks={reorderFileBookmarks}
                  onCreateGroup={createFileBookmarkGroup}
                  onUpdateGroup={updateFileBookmarkGroup}
                  onDeleteGroup={deleteFileBookmarkGroup}
                  onReorderGroups={reorderFileBookmarkGroups}
                  onRequestClose={closeBookmarksWorkbench}
                />
              ) : (
                <>
                  <header className={styles['files-panel-heading']}>
                    <span>
                      <Info size={15} aria-hidden="true" />
                      {t('files.details')}
                    </span>
                    <Button
                      type="text"
                      className={styles['files-chrome-button']}
                      aria-label={t('app.close')}
                      icon={<X size={15} aria-hidden="true" />}
                      onClick={closeInspector}
                    />
                  </header>
                  <FileDetailPanel
                    api={api}
                    directorySizeCache={directorySizeCache}
                    sourceName={data.fileAccessProfiles?.find((profile) => profile.id === activeFileSession?.file_access_profile_id)?.name ?? activeFileSessionHostName ?? activeFileSession?.engine ?? ''}
                    fileSession={activeFileSession ?? undefined}
                    listingReadAt={workspaceViewState.listing?.read_at ?? ''}
                    entry={activeEntry}
                    connected={fileActionsEnabled}
                    directorySizeEnabled={fileActionsEnabled && !directoryRequestLoading}
                    onDirectorySizeError={notifyError}
                    onEditPermissions={openPermissions}
                  />
                </>
              )}
            </FilesSidePanel>
          ) : null}
        </div>

        <FilesBottomDrawer
          id="files-bottom-drawer"
          open={transfersOpen || localConsoleOpen}
          height={layoutPreferences.bottomDrawerHeight}
          minimumContentHeight={200}
          ariaLabel={transfersOpen ? t('files.transfers') : t('files.localMappings')}
          resizeLabel={t('files.resizeBottomDrawer')}
          className={transfersOpen ? 'is-transfer-content' : localConsoleOpen ? 'is-local-content' : undefined}
          autoFocusOnOpen={transfersOpen}
          onHeightChange={(height) => {
            setLayoutPreferences((current) => ({ ...current, bottomDrawerHeight: height }))
          }}
          onEscape={transfersOpen
            ? closeTransfers
            : localConsoleOpen
              ? () => {
                  setDownloadDestinationRequest(null)
                  closeLocalConsole()
                }
              : undefined}
        >
          {transfersOpen ? (
            <TransferQueueDock className={styles['files-transfer-dock']}>
              <header className={`${styles['files-panel-heading']} ${styles['files-transfer-heading']}`}>
                <span>
                  <Activity size={15} aria-hidden="true" />
                  {t('files.transfers')}
                </span>
                <div className={styles['files-transfer-scope']} role="group" aria-label={t('files.transferScope')}>
                  <button
                    type="button"
                    aria-pressed={transferScope === 'session'}
                    className={transferScope === 'session' ? styles['is-active'] : ''}
                    onClick={() => setTransferScope('session')}
                  >
                    {t('files.currentSession')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={transferScope === 'all'}
                    className={transferScope === 'all' ? styles['is-active'] : ''}
                    onClick={() => setTransferScope('all')}
                  >
                    {t('files.allSessions')}
                  </button>
                </div>
                <Button
                  type="text"
                  className={styles['files-chrome-button']}
                  aria-label={t('app.close')}
                  icon={<X size={15} aria-hidden="true" />}
                  onClick={closeTransfers}
                />
              </header>
              <TransferQueuePanel
                focusedTransferId={notificationTransferId}
                onFocusedTransferHandled={onNotificationTransferHandled}
                transfers={scopedTransfers}
                pendingOperations={scopedPendingOperations}
                pendingActionIds={pendingTransferActionIds}
                hostNames={transferHostNames}
                showHostContext={transferScope === 'all'}
                liveConnected={transferEventsConnected}
                onRefresh={refreshTransfers}
                onDismissPending={removePendingTransferOperation}
                onCancel={async (id) => {
                  const succeeded = await runTransferAction(id, () => api.deleteTransfer(id))
                  if (succeeded) {
                    try {
                      await refreshTransfers()
                    } catch (actionError) {
                      notifyError(actionError)
                    }
                  }
                }}
                onDelete={(id, options) => runTransferAction(id, async () => {
                  await api.deleteTransfer(id)
                  removeTransfer(id)
                }, !options?.silent)}
                onRetry={async (id) => {
                  await runTransferAction(id, async () => {
                    const task = await api.retryTransfer(id)
                    upsertTransfer(task)
                  })
                }}
              />
            </TransferQueueDock>
          ) : null}

          <LocalDownloadConsole
            api={api}
            open={localConsoleOpen}
            mappings={data.localPathMappings}
            session={localDownloadSession}
            selection={localDownloadSelection}
            preferredTarget={effectiveLocalDownloadTarget ? {
              mappingId: effectiveLocalDownloadTarget.mappingId,
              path: effectiveLocalDownloadTarget.path,
            } : null}
            refreshRequests={localRefreshRequests}
            operationBlocked={
              localDownloadOperationActive
              && !(
                localDownloadOperationSourcesRef.current.size === 1
                && localDownloadOperationSourcesRef.current.has('console')
              )
            }
            onClose={() => {
              setDownloadDestinationRequest(null)
              closeLocalConsole()
            }}
            onDownload={downloadToLocalTarget}
            onDropActiveChange={handleLocalConsoleDropActiveChange}
            onOperationActiveChange={handleLocalConsoleOperationActiveChange}
            onTargetChange={setLocalDownloadTarget}
            onCreateMapping={onCreateLocalPathMapping}
            onUpdateMapping={onUpdateLocalPathMapping}
            onDeleteMapping={onDeleteLocalPathMapping}
            onReorderMappings={onReorderLocalPathMappings}
          />
        </FilesBottomDrawer>

        <footer className={styles['files-status-bar']}>
          <div className={styles['files-status-overview']}>
            <span className={styles['files-status-count']}>
              {t('files.itemCount', { count: entries.length })}
              {selectedPaths.length > 0 ? ` · ${t('files.selectedCount', { count: selectedPaths.length })}` : ''}
            </span>
            <span className={`${styles['files-status-connection']} ${styles[`is-${connectionStatusKey}`]}`}>
              <i aria-hidden="true" />
              {activeFileSession
                ? `${activeFileSessionHostName ?? shortId(activeFileSession.id)} · ${t(`files.sessionStatus.${connectionStatusKey}`)}`
                : t('files.noFileSession')}
            </span>
          </div>
          <div className={styles['files-status-actions']}>
            <LocalDownloadQuickTarget
              ref={localConsoleToggleRef}
              api={api}
              target={effectiveLocalDownloadTarget}
              session={localDownloadSession}
              expanded={localConsoleOpen}
              disabled={
                localDownloadOperationActive
                && !(
                  localDownloadOperationSourcesRef.current.size === 1
                  && localDownloadOperationSourcesRef.current.has('quick-target')
                )
              }
              onOpen={() => {
                if (localDownloadOperationSourcesRef.current.size > 0) {
                  return
                }
                if (localConsoleOpen) {
                  closeLocalConsole()
                  return
                }
                setDownloadDestinationRequest(null)
                openLocalConsole()
              }}
              onDownload={downloadToLocalTarget}
              onDropActiveChange={handleLocalQuickTargetDropActiveChange}
              onOperationActiveChange={handleLocalQuickTargetOperationActiveChange}
            />
            <button
              type="button"
              className={`${styles['files-transfer-summary']} ${activeTransferCount > 0 ? styles['is-active'] : ''}`}
              data-tour="files-transfers"
              disabled={localDownloadOperationActive}
              aria-label={activeTransferCount > 0
                ? t('files.activeTransferCount', { count: activeTransferCount })
                : t('files.transfers')}
              aria-controls="files-bottom-drawer"
              aria-expanded={transfersOpen}
              onClick={(event) => {
                if (localDownloadOperationSourcesRef.current.size > 0) {
                  return
                }
                lastTransferTriggerRef.current = event.currentTarget
                if (transfersOpen && transferScope === 'all') {
                  closeTransfers()
                } else {
                   setTransferScope('all')
                   setAuxiliarySurface('transfers')
                   if (
                     sidePanelModeRef.current === 'bookmarks'
                     || window.innerWidth < 1280
                   ) {
                     updateSidePanelMode('none')
                   }
                }
              }}
            >
              <Activity size={13} aria-hidden="true" />
              {activeTransferCount > 0 ? (
                <TransferSummary count={activeTransferCount} scopeKey={activeTransfers.map((task) => task.id).join(',')}
                  progress={activeTransfers.length > 0 ? activeTransferProgress : undefined}
                  speed={activeTransfers.length > 0 ? activeTransferSpeed : undefined} />
              ) : (
                <span>{t('files.noActiveTransfers')}</span>
              )}
            </button>
          </div>
        </footer>
      </main>

      {(dragActive || remoteMoveDrag) && !localDownloadDropActive ? (
        <div
          className={`${styles['files-drop-mask']} ${remoteMoveDrag ? styles['is-move'] : ''}`}
          role="status"
          aria-live="polite"
        >
          <span className={styles['files-drop-mask-icon']} aria-hidden="true">
            {remoteMoveDrag ? <FolderDown size={17} /> : <Upload size={17} />}
          </span>
          <span className={styles['files-drop-mask-copy']}>
            <strong>
              {remoteMoveDrag
                ? remoteMoveTargetDirectoryName
                  ? t('files.dropMoveToDirectory', { name: remoteMoveTargetDirectoryName })
                  : t('files.dropMoveChooseDirectory')
                : dropTargetDirectoryName
                  ? t('files.dropUploadToDirectory', { name: dropTargetDirectoryName })
                  : t('files.dropUpload')}
            </strong>
            {remoteMoveDrag?.paths.length && remoteMoveDrag.paths.length > 1 ? (
              <small>{t('files.selectedCount', { count: remoteMoveDrag.paths.length })}</small>
            ) : null}
          </span>
        </div>
      ) : null}
      <UploadConflictDialog {...uploadConflictDecision.dialogProps} />
      {deleteSource ? <FileDeleteOperationModal api={api} paths={deleteSource.paths} onClose={() => setDeleteSource(null)} onStart={async () => {
        if (activeFileSessionId !== deleteSource.fileSessionId || !isCurrentFileListingAvailable(deleteSource.fileSessionId, deleteSource.generation)) {
          throw new Error(t('files.connectionRequired'))
        }
        if (!operationCapabilities.remove) throw new Error(t('files.deletion.unavailable'))
        return api.createFileSessionDeleteOperation(deleteSource.fileSessionId, deleteSource.generation, deleteSource.paths)
      }} onFinished={(task) => {
        const session = fileSessionsRef.current.find((item) => item.id === task.file_session_id)
        if (activeFileSessionIdRef.current === task.file_session_id && session?.status === 'connected'
          && session.connection_generation === deleteSource.generation) void loadDirectory(currentPath, { kind: 'refresh' })
      }} /> : null}
      {moveOperation ? <FileMoveOperationModal key={moveOperation.task.id} api={api} initialTask={moveOperation.task} rename={moveOperation.rename} onClose={() => setMoveOperation(null)} onFinished={(task) => {
        if (task.status === 'completed' && !task.partial && moveOperation.clipboard) {
          setRemoteClipboard((current) => matchesRemoteClipboard(current, moveOperation.clipboard) ? null : current)
        }
        if (activeFileSessionIdRef.current === task.file_session_id) void loadDirectory(currentPath, { kind: 'refresh' })
        const succeeded = task.status === 'completed' && !task.partial
        const feedback = task.error_code === 'SFTP_RENAME_UNCERTAIN' ? 'uncertain' : task.partial ? 'partial' : task.status === 'cancelled' ? 'cancelled' : succeeded ? 'done' : 'failed'
        notification[succeeded ? 'success' : 'warning']({ title: t(`files.move.feedback.${feedback}`, { action: t(moveOperation.rename ? 'files.rename' : 'files.move.action') }), duration: 5 })
      }} /> : null}
      {remoteCopySource ? (
        <RemoteCopyModal
          profiles={data.fileAccessProfiles}
          open
          source={remoteCopySource}
          hosts={data.hosts}
          fileSessions={data.fileSessions}
          getHostIconUrl={getHostIconUrl}
          listDirectories={listRemoteCopyDirectories}
          createDirectory={createRemoteCopyDirectory}
          createRemoteCopy={createRemoteCopyTransfer}
          confirmOverwrite={confirmRemoteCopyOverwrite}
          onCreated={handleRemoteCopyCreated}
          onClose={() => setRemoteCopySource(null)}
        />
      ) : null}
      {advancedRenameSource ? (
        <Suspense fallback={null}>
          <AdvancedRenameModal
            api={api}
            open
            source={advancedRenameSource}
            onClose={() => setAdvancedRenameSource(null)}
            onCompleted={() => {
              const source = advancedRenameSource
              setAdvancedRenameSource(null)
              if (
                activeFileSession?.id === source.fileSessionId
                && (activeFileSession.connection_generation ?? 0) === source.connectionGeneration
                && normalizeRemotePath(currentPath) === source.directory
              ) {
                setSelectedPaths([])
                void loadDirectory(source.directory, { kind: 'refresh' })
              }
            }}
            onDirectoryRefresh={() => {
              const source = advancedRenameSource
              if (
                activeFileSession?.id === source.fileSessionId
                && (activeFileSession.connection_generation ?? 0) === source.connectionGeneration
                && normalizeRemotePath(currentPath) === source.directory
              ) {
                return loadDirectory(source.directory, { kind: 'refresh' }).then(() => undefined)
              }
              return undefined
            }}
          />
        </Suspense>
      ) : null}
      {renameTarget ? (
        <RemoteRenameModal
          initialName={renameTarget.entry.name}
          onClose={() => setRenameTarget(null)}
          onSubmit={async (name) => {
            const { entry, fileSessionId, connectionGeneration } = renameTarget
            if (!isCurrentFileListingAvailable(fileSessionId, connectionGeneration)) {
              throw new Error(t('files.connectionRequired'))
            }
            const targetPath = joinPath(parentPath(entry.path), name)
            const task = await api.createFileSessionRenameOperation(fileSessionId, connectionGeneration, entry.path, targetPath)
            setMoveOperation({ task, clipboard: null, rename: { sourcePath: entry.path, targetPath } })
          }}
        />
      ) : null}
      <RemotePermissionModal
        entry={permissionTarget?.fileSessionId === activeFileSessionId ? permissionTarget.entry : null}
        open={permissionTarget?.fileSessionId === activeFileSessionId}
        saving={permissionSaving}
        onCancel={() => setPermissionTarget(null)}
        onSubmit={(entry, mode) => {
          if (permissionTarget?.fileSessionId === activeFileSessionId) {
            void applyPermissions(permissionTarget.fileSessionId, entry, mode)
          }
        }}
      />
      {textEditorTarget?.fileSessionId === activeFileSessionId ? (
        <Suspense fallback={null}>
          <RemoteTextEditorModal
            readOnly={!operationCapabilities.write}
            api={api}
            open
            disabled={!fileSessionConnected || activeFileSessionClosing}
            closing={activeFileSessionClosing}
            fileSessionId={textEditorTarget.fileSessionId}
            connectionGeneration={activeFileSession?.connection_generation ?? 0}
            path={textEditorTarget.path}
            theme={theme}
            terminalSettings={data.settings.terminal}
            onClose={() => setTextEditorTarget(null)}
            onSaved={(entry) => handleTextFileSaved(textEditorTarget.fileSessionId, entry)}
          />
        </Suspense>
      ) : null}
      {imageViewerTarget?.fileSessionId === activeFileSessionId ? (
        <Suspense fallback={null}>
          <RemoteImageViewerModal
            api={api}
            open
            fileSessionId={imageViewerTarget.fileSessionId}
            path={imageViewerTarget.path}
            theme={theme}
            onClose={() => setImageViewerTarget(null)}
          />
        </Suspense>
      ) : null}
    </section>
  )
}

interface PathTrailProps {
  path: string
  ariaLabel: string
  rootLabel: string
  dropTargetPath: string | null
  disabled: boolean
  onNavigate: (path: string) => void
  onDragOver: (path: string, event: DragEvent<HTMLButtonElement>) => void
  onDragLeave: (path: string, event: DragEvent<HTMLButtonElement>) => void
  onDrop: (path: string, event: DragEvent<HTMLButtonElement>) => void
}

function PathTrail({
  path,
  ariaLabel,
  rootLabel,
  dropTargetPath,
  disabled,
  onNavigate,
  onDragOver,
  onDragLeave,
  onDrop,
}: PathTrailProps) {
  const parts = normalizeRemotePath(path).split('/').filter(Boolean)
  const normalizedDropTargetPath = dropTargetPath ? normalizeRemotePath(dropTargetPath) : null
  const crumbs = [{ label: '/', path: '/' }]
  parts.forEach((part, index) => {
    crumbs.push({ label: part, path: `/${parts.slice(0, index + 1).join('/')}` })
  })
  const items = crumbs.map((crumb, index) => {
    const current = index === crumbs.length - 1
    const dropTarget = normalizedDropTargetPath === crumb.path
    return {
      key: crumb.path,
      title: (
        <Tooltip title={index === 0 ? rootLabel : crumb.label} mouseEnterDelay={0.45}>
          <button
            type="button"
            className={`${styles['files-workspace-breadcrumb-link']} ${current ? styles['is-current'] : ''} ${
              index === 0 ? styles['is-root'] : ''
            } ${
              dropTarget ? styles['is-drop-target'] : ''
            }`}
            aria-label={index === 0 ? rootLabel : crumb.label}
            aria-current={current ? 'page' : undefined}
            tabIndex={current ? -1 : undefined}
            disabled={disabled}
            onClick={() => {
              if (!current) {
                onNavigate(crumb.path)
              }
            }}
            onDragEnter={(event) => onDragOver(crumb.path, event)}
            onDragOver={(event) => onDragOver(crumb.path, event)}
            onDragLeave={(event) => onDragLeave(crumb.path, event)}
            onDrop={(event) => void onDrop(crumb.path, event)}
          >
            {index === 0 ? <Folder size={14} strokeWidth={2} aria-hidden="true" /> : crumb.label}
          </button>
        </Tooltip>
      ),
    }
  })

  return (
    <Breadcrumb
      className={styles['files-workspace-breadcrumb']}
      aria-label={ariaLabel}
      separator={<ChevronRight size={12} strokeWidth={2.2} />}
      items={items}
    />
  )
}

function ResizableFileHeaderCell({
  resizeKey,
  resizeLabel,
  resizeValue,
  resizeMinimum,
  resizeMaximum,
  onResizeStart,
  onResizeKeyDown,
  className,
  children,
  ...props
}: ResizableFileHeaderCellProps) {
  const resizable = resizeKey && onResizeStart

  return (
    <th {...props} className={`${className ?? ''}${resizable ? ' is-files-resizable-column' : ''}`.trim()}>
      {children}
      {resizable ? (
        <span
          className={styles['files-table-column-resizer']}
          data-files-drag-block
          data-resize-key={resizeKey}
          role="separator"
          aria-orientation="vertical"
          aria-label={resizeLabel}
          aria-valuenow={resizeValue}
          aria-valuemin={resizeMinimum}
          aria-valuemax={resizeMaximum}
          aria-valuetext={resizeValue === undefined ? undefined : `${resizeValue}px`}
          tabIndex={0}
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => onResizeStart(resizeKey, event)}
          onKeyDown={(event) => onResizeKeyDown?.(resizeKey, event)}
        />
      ) : null}
    </th>
  )
}

function FilesDirectorySkeleton({ label }: { label: string }) {
  return (
    <div className={styles['files-directory-skeleton']} role="status" aria-label={label}>
      <div className={styles['files-directory-skeleton-head']} />
      {Array.from({ length: 9 }, (_, index) => (
        <div key={index} className={styles['files-directory-skeleton-row']}>
          <span />
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  )
}

function FileDetailPanel({
  api,
  directorySizeCache,
  sourceName,
  fileSession,
  listingReadAt,
  entry,
  connected,
  directorySizeEnabled,
  onDirectorySizeError,
  onEditPermissions,
}: {
  api: FileGateway
  directorySizeCache: DirectorySizeResultCache
  sourceName: string
  fileSession?: FileSession
  listingReadAt: string
  entry: RemoteFileEntry | null
  connected: boolean
  directorySizeEnabled: boolean
  onDirectorySizeError: (error: unknown) => void
  onEditPermissions: (entry: RemoteFileEntry) => void
}) {
  const { t } = useTranslation()
  const extended = entry?.extended?.filter((item) => item.type || item.data) ?? []
  const canEditPermissions = fileOperationCapabilities(fileSession).permissions
  const directorySizeSupported = entry?.kind === 'directory'
    && fileSession?.capabilities?.includes('directory_size')

  return (
    <section className={styles['files-detail-panel']}>
      {entry ? (
        <>
          <div className={styles['files-detail-hero']}>
            <span className={`${styles['files-detail-kind-icon']} ${entry.kind === 'directory' ? styles['is-directory'] : ''}`}>
              {entry.kind === 'directory' ? <Folder size={19} aria-hidden="true" /> : <File size={19} aria-hidden="true" />}
            </span>
            <div className={styles['files-detail-hero-copy']}>
              <strong>{entry.name}</strong>
              <span>{sourceName}</span>
            </div>
          </div>
          <dl className={styles['files-detail-list']}>
            <div>
              <dt>{t('files.path')}</dt>
              <dd>{renderFileDetailValue(entry.path)}</dd>
            </div>
            <div>
              <dt>{t('files.kind')}</dt>
              <dd>{renderFileDetailValue(t(`files.kindName.${entry.kind}`))}</dd>
            </div>
            <div>
              <dt>{t(directorySizeSupported ? 'files.directorySize.label' : 'files.size')}</dt>
              <dd>
                {directorySizeSupported && fileSession ? (
                  <DirectorySizeField
                    api={api}
                    cache={directorySizeCache}
                    source={{
                      fileSessionId: fileSession.id,
                      connectionGeneration: fileSession.connection_generation ?? 0,
                      path: entry.path,
                      listingReadAt,
                    }}
                    enabled={directorySizeEnabled}
                    onError={onDirectorySizeError}
                  />
                ) : renderFileDetailValue(entry.kind === 'directory' ? '-' : formatBytes(entry.size))}
              </dd>
            </div>
            {entry.mode ? <div>
              <dt>{t('files.mode')}</dt>
              <dd>{renderFileDetailValue(entry.mode)}</dd>
            </div> : null}
            {canEditPermissions || entry.permissions || entry.permission_octal ? <div>
              <dt>{t('files.permissions')}</dt>
              <dd className={styles['files-permission-detail']}>
                {renderFileDetailValue(formatPermission(entry))}
                {canEditPermissions ? <Tooltip title={connected ? null : t('files.connectionRequired')}>
                  <Button
                    type="text"
                    size="small"
                    className={styles['files-inline-action']}
                    disabled={!connected}
                    icon={<ShieldCheck size={13} />}
                    onClick={() => onEditPermissions(entry)}
                  >
                    {t('files.editPermissions')}
                  </Button>
                </Tooltip> : null}
              </dd>
            </div> : null}
            <div>
              <dt>{t('files.modified')}</dt>
              <dd>{renderFileDetailValue(formatDate(entry.modified_at))}</dd>
            </div>
            {entry.accessed_at ? <div>
              <dt>{t('files.accessed')}</dt>
              <dd>{renderFileDetailValue(formatDate(entry.accessed_at))}</dd>
            </div> : null}
            <div>
              <dt>{t('files.hidden')}</dt>
              <dd>{renderFileDetailValue(entry.is_hidden ? t('files.yes') : t('files.no'))}</dd>
            </div>
            {entry.uid != null ? <div>
              <dt>{t('files.ownerUid')}</dt>
              <dd>{renderFileDetailValue(entry.uid)}</dd>
            </div> : null}
            {entry.gid != null ? <div>
              <dt>{t('files.groupGid')}</dt>
              <dd>{renderFileDetailValue(entry.gid)}</dd>
            </div> : null}
            {entry.target ? (
              <div>
                <dt>{t('files.symlinkTarget')}</dt>
                <dd>{renderFileDetailValue(entry.target)}</dd>
              </div>
            ) : null}
            {extended.map((item, index) => (
              <div key={`${item.type}-${index}`}>
                <dt>{item.type || t('files.extendedType')}</dt>
                <dd>{renderFileDetailValue(item.data)}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <div className={styles['files-quiet-empty']}>
          <strong>{t('files.noSelection')}</strong>
          <span>{t('files.noSelectionHint')}</span>
        </div>
      )}
    </section>
  )
}

function renderFileDetailValue(value?: string | number | null) {
  const display = value === undefined || value === null || value === '' ? '-' : String(value)
  return (
    <Tooltip
      title={display === '-' ? null : display}
      placement="topRight"
      mouseEnterDelay={0.35}
      classNames={{ root: styles['file-detail-tooltip'] }}
    >
      <span className={styles['files-detail-value']}>{display}</span>
    </Tooltip>
  )
}

function FileSessionCachedDirectoryOverlay({
  fileSession,
  closing,
  recovering,
  onRecover,
}: {
  fileSession: FileSession
  closing: boolean
  recovering: boolean
  onRecover: (fileSession: FileSession) => Promise<void>
}) {
  const { t } = useTranslation()
  const terminal = fileSession.status === 'failed' || fileSession.status === 'disconnected'
  const copy = fileSessionRecoveryStatusCopy(fileSession, recovering, closing, t)
  const showRecoveryAction = !closing && (recovering || (terminal && canRecoverFileSession(fileSession)))

  return (
    <div
      className={`${styles['files-session-cache-overlay']} ${recovering || closing ? styles['is-recovering'] : ''}`}
      role={terminal && !recovering && !closing ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span className={styles['files-session-cache-overlay-icon']} aria-hidden="true">
        {recovering || closing ? <CircleDashed size={16} /> : <XCircle size={16} />}
      </span>
      <span className={styles['files-session-cache-overlay-copy']}>
        <strong>{copy.title}</strong>
        <small>{copy.detail}</small>
      </span>
      {showRecoveryAction ? (
        <Button
          className={`${uiStyles['secondary-button']} secondary-button`}
          size="small"
          loading={recovering}
          disabled={recovering}
          onClick={() => void onRecover(fileSession)}
        >
          {t('files.reconnect')}
        </Button>
      ) : null}
    </div>
  )
}

function FileSessionProgress({
  fileSession,
  proxyRoute,
  closing,
  recovering,
  onRecover,
}: {
  fileSession: FileSession
  proxyRoute: 'target' | 'jump' | null
  closing: boolean
  recovering: boolean
  onRecover: (fileSession: FileSession) => Promise<void>
}) {
  const { t } = useTranslation()
  const progress = Math.max(0, Math.min(100, fileSession.progress ?? 0))
  const phase = fileSession.phase ?? 'queued'
  const terminal = fileSession.status === 'failed' || fileSession.status === 'disconnected'
  const usesSSH = Boolean(fileSession.ssh_profile_id) || !fileSession.engine || fileSession.engine === 'sftp'
  const phaseOrder: FileSessionPhase[] = fileSession.status === 'waiting_trust'
    ? waitingTrustFileSessionPhaseOrder
    : usesSSH ? fileSessionPhaseOrder : ['queued', 'resolving_auth', 'dialing', 'ready']
  const currentIndex = phaseOrder.indexOf(phase)
  const phaseLabel = proxyRoute && phase === 'dialing'
    ? t(proxyRoute === 'jump'
      ? 'connection.proxyDialingJumpHost'
      : 'connection.proxyDialingTarget')
    : t(`files.sessionPhase.${phase}`)

  if (closing || terminal) {
    const copy = fileSessionRecoveryStatusCopy(fileSession, recovering, closing, t)

    return (
      <div className={`${styles['files-session-progress']} ${styles['is-terminal']}`} role="status" aria-live="polite">
        <div className={`${styles['files-session-terminal-icon']} ${recovering || closing ? styles['is-recovering'] : ''}`}>
          {recovering || closing ? <CircleDashed size={22} aria-hidden="true" /> : <XCircle size={22} aria-hidden="true" />}
        </div>
        <div className={styles['files-session-terminal-copy']}>
          <strong>{copy.title}</strong>
          <span>{copy.detail}</span>
        </div>
        {!closing && canRecoverFileSession(fileSession) ? (
          <Button
            className={`${uiStyles['secondary-button']} secondary-button`}
            size="small"
            loading={recovering}
            disabled={recovering}
            onClick={() => void onRecover(fileSession)}
          >
            {t('files.reconnect')}
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <div className={styles['files-session-progress']} role="status" aria-live="polite">
      <div className={`${styles['connection-progress-head']} connection-progress-head`}>
        <span>{phaseLabel}</span>
        <strong>{progress}%</strong>
      </div>
      <div
        className={`${styles['connection-progress-bar']} connection-progress-bar`}
        role="progressbar"
        aria-label={phaseLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <span style={{ width: `${progress}%` }} />
      </div>
      <div className={`${styles['connection-phase-row']} ${styles['files-session-phase-row']} connection-phase-row`}>
        {phaseOrder.map((item, index) => {
          const state = fileSessionPhaseState(fileSession, index, currentIndex)
          const Icon = state === 'done' ? CheckCircle2 : state === 'failed' ? XCircle : state === 'active' ? CircleDashed : Circle
          return (
            <span
              key={item}
              className={`${styles['connection-phase']} ${
                state === 'active'
                  ? styles['connection-phase-active']
                  : state === 'done'
                    ? styles['connection-phase-done']
                    : state === 'failed'
                      ? styles['connection-phase-failed']
                      : ''
              } connection-phase is-${state}`}
              title={t(`files.sessionPhase.${item}`)}
            >
              <Icon size={13} aria-hidden="true" />
              <span>{t(`files.sessionPhaseShort.${item}`)}</span>
            </span>
          )
        })}
      </div>
      <div className={styles['files-session-progress-footer']}>
        <span>{t(`files.sessionStatus.${fileSession.status}`)}</span>
        {recovering ? (
          <Button
            className={`${uiStyles['secondary-button']} secondary-button`}
            size="small"
            loading
            disabled
          >
            {t('files.reconnect')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function fileSessionRecoveryStatusCopy(
  fileSession: FileSession,
  recovering: boolean,
  closing: boolean,
  t: ReturnType<typeof useTranslation>['t'],
) {
  if (closing) {
    return {
      title: t('files.closingFileSession'),
      detail: t('files.closingFileSessionHint'),
    }
  }
  if (recovering) {
    return {
      title: t('workbench.files.recovering'),
      detail: t('workbench.files.recoveringHint'),
    }
  }
  if (isTerminatedFileSession(fileSession)) {
    return {
      title: t('workbench.files.sessionExpired'),
      detail: t('workbench.files.sessionExpiredHint'),
    }
  }
  if (fileSession.status === 'disconnected') {
    return {
      title: t('workbench.files.fileDisconnected'),
      detail: t('workbench.files.fileDisconnectedHint'),
    }
  }
  if (fileSession.status === 'failed') {
    return {
      title: t('workbench.files.connectFailed'),
      detail: fileSessionRecoveryErrorMessage(fileSession.error_code || '', t),
    }
  }
  if (fileSession.status === 'waiting_trust') {
    return {
      title: t('workbench.files.waitingTrust'),
      detail: t('workbench.files.waitingTrustHint'),
    }
  }
  return {
    title: t('workbench.files.connecting'),
    detail: t('workbench.files.preparing'),
  }
}

function fileSessionPhaseState(fileSession: FileSession, index: number, currentIndex: number) {
  if (fileSession.status === 'failed') {
    return index === currentIndex ? 'failed' : index < currentIndex ? 'done' : 'idle'
  }
  if (fileSession.status === 'waiting_trust') {
    return index === currentIndex ? 'active' : index < currentIndex ? 'done' : 'idle'
  }
  if (currentIndex < 0) {
    return 'idle'
  }
  if (index < currentIndex) {
    return 'done'
  }
  if (index === currentIndex) {
    return 'active'
  }
  return 'idle'
}

function formatPermission(entry: RemoteFileEntry) {
  if (entry.permission_octal && entry.permissions) {
    return `${entry.permissions} (${entry.permission_octal})`
  }
  return entry.permission_octal || entry.permissions || '-'
}

function shortId(id: string) {
  return id.length > 6 ? id.slice(-6) : id
}

function fileSessionRecoveryErrorCode(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && code) {
      return code
    }
  }
  return 'SFTP_RECONNECT_FAILED'
}

function fileSessionRecoveryErrorMessage(
  errorCode: string,
  t: ReturnType<typeof useTranslation>['t'],
) {
  switch (errorCode) {
    case 'SFTP_FILE_SESSION_NOT_FOUND':
      return t('workbench.files.sessionExpiredHint')
    case 'REQUEST_TIMEOUT':
    case 'SFTP_CONNECT_TIMEOUT':
      return t('workbench.files.recoveryTimeout')
    case 'SFTP_SOURCE_SESSION_NOT_FOUND':
    case 'SFTP_SOURCE_SESSION_DISCONNECTED':
      return t('workbench.files.recoverySourceUnavailable')
    case 'PROXY_CONFIG_INVALID':
      return t('connection.proxyError.configInvalid')
    case 'PROXY_AUTH_REQUIRED':
      return t('connection.proxyError.authRequired')
    case 'PROXY_TIMEOUT':
      return t('connection.proxyError.timeout')
    case 'PROXY_CONNECT_FAILED':
      return t('connection.proxyError.connectFailed')
    case 'PROXY_TUNNEL_FAILED':
      return t('connection.proxyError.tunnelFailed')
    case 'NETWORK_ERROR':
    case 'SFTP_CONNECT_FAILED':
    case 'SFTP_RECONNECT_FAILED':
      return t('workbench.files.recoveryUnavailable')
    default:
      return t('workbench.files.recoveryUnknown')
  }
}
