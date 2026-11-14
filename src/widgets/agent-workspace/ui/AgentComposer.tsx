import { ArrowUp, Check, CornerDownLeft, Eye, FileCode2, Minimize2, Paperclip, Pencil, RefreshCw, Square, Waypoints, X } from 'lucide-react'
import { Button, Input, Tooltip, type GetRef } from 'antd'
import { memo, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { agentResourceBindingKey } from '#entities/agent'
import { IntegrationSourcePicker } from '#features/agent-integrations'
import { LocalDirectoryPicker } from '#features/agent-local-tools'
import { uiStyles } from '#shared/ui'
import type {
  AgentQueuedTurnMovePlacement,
  AgentReasoningLevel,
} from '#entities/agent'
import {
  AgentApprovalModeControl,
  type AgentApprovalMode,
  type AgentApprovalPolicyState,
} from '#features/agent-approval-policy'
import type {
  AgentWorkspaceDraftAttachment,
  AgentWorkspaceProps,
  AgentWorkspaceResourceContext,
  AgentWorkspaceRunStatus,
} from '../model/types.ts'
import { isActiveAgentRun } from '../model/types.ts'
import { useAgentComposerHistory } from '../model/useAgentComposerHistory.ts'
import { useAgentSlashCommands } from '../model/useAgentSlashCommands.ts'
import { AgentResponseOptionsMenu } from './AgentResponseOptionsMenu.tsx'
import { AgentResourceBindingControl } from './AgentResourceBindingControl.tsx'
import { AgentAttachmentThumbnail } from './AgentAttachmentThumbnail.tsx'
import { AgentTerminalReferenceCard } from './AgentTerminalReferenceCard.tsx'
import { AgentQueuedTurnList } from './AgentQueuedTurnList.tsx'
import { AgentSlashCommandMenu } from './AgentSlashCommandMenu.tsx'
import { AgentProfileConnectionStatus } from './AgentProfileConnectionStatus.tsx'
import styles from './AgentComposer.module.scss'

export const AgentComposer = memo(function AgentComposer({
  onReadIntegrations, onChangeIntegration,
  onReadLocalDirectory, onChangeLocalDirectory,
  presentation,
  onLoadLocalAttachment,
  value,
  focusKey,
  paneActive = true,
  sessionKey,
  inputHistory,
  runStatus,
  disabled,
  stopDisabled,
  submitDisabled,
  resourceContexts = [],
  resourceChangeDisabled,
  resourceRecoveryDisabled = false,
  queueExecutionBlocked = false,
  slashCandidates,
  slashAvailability,
  sshProfileAssociationMode = 'on_demand',
  profileConnection,
  contextCompressionPending = false,
  contextCompressionDisabled = false,
  attachments,
  queuedTurns,
  queueState,
  queuedTurnEdit,
  supportsImages,
  models,
  selectedModelId,
  selectedModelName,
  selectedModelAlias,
  selectedProviderName,
  defaultModelId,
  responseOptionsOverridden,
  selectedReasoningLevel,
  supportedReasoningLevels,
  approvalPolicy,
  approvalModeDisabled,
  modelSelectionDisabled,
  reasoningSelectionDisabled,
  onChange,
  onAttachFiles,
  onRemoveAttachment,
  onRetryAttachment,
  onPreviewAttachment,
  onPreviewQueuedAttachment,
  onLoadQueuedAttachment,
  onSend,
  onQueueTurn,
  onQueuedTurnEditChange,
  onRemoveQueuedTurnEditAttachment,
  onSaveQueuedTurnEdit,
  onCancelQueuedTurnEdit,
  onBeginQueuedTurnEdit,
  onDeleteQueuedTurn,
  onMoveQueuedTurn,
  onSteerQueuedTurn,
  onResumeQueue,
  onStop,
  onModelChange,
  onReasoningChange,
  onApprovalModeChange,
  onResetResponseOptions,
  onOpenSettings,
  onReplaceResourceBinding,
  onRemoveResourceBinding,
  onRecoverResourceBinding,
  onCancelResourceRecovery,
  onExecuteSlashCommand,
  onRetryProfileConnection,
  onCancelProfileConnection,
  onDismissProfileConnection,
  onContextCompressionPendingChange,
}: {
  onReadIntegrations?: AgentWorkspaceProps['onReadIntegrations']
  onReadLocalDirectory?: AgentWorkspaceProps['onReadLocalDirectory']
  onChangeLocalDirectory?: AgentWorkspaceProps['onChangeLocalDirectory']
  onChangeIntegration?: AgentWorkspaceProps['onChangeIntegration']
  value: string
  focusKey?: number
  paneActive?: boolean
  sessionKey: string
  presentation?: import('../model/types.ts').AgentWorkspacePresentation
  onLoadLocalAttachment?: (clientId: string, signal?: AbortSignal) => Promise<Blob>
  inputHistory: readonly string[]
  runStatus: AgentWorkspaceRunStatus
  disabled: boolean
  stopDisabled: boolean
  submitDisabled: boolean
  resourceContexts?: AgentWorkspaceResourceContext[]
  resourceChangeDisabled: boolean
  resourceRecoveryDisabled?: boolean
  queueExecutionBlocked?: boolean
  slashCandidates?: AgentWorkspaceProps['slashCandidates']
  slashAvailability?: AgentWorkspaceProps['slashAvailability']
  sshProfileAssociationMode?: AgentWorkspaceProps['sshProfileAssociationMode']
  profileConnection?: AgentWorkspaceProps['profileConnection']
  contextCompressionPending?: boolean
  contextCompressionDisabled?: boolean
  attachments: AgentWorkspaceDraftAttachment[]
  queuedTurns: AgentWorkspaceProps['queued_turns']
  queueState?: AgentWorkspaceProps['queue_state']
  queuedTurnEdit?: AgentWorkspaceProps['queued_turn_edit']
  supportsImages: boolean
  models: AgentWorkspaceProps['models']
  selectedModelId?: string
  selectedModelName?: string
  selectedModelAlias?: string
  selectedProviderName?: string
  defaultModelId?: string
  responseOptionsOverridden?: boolean
  selectedReasoningLevel: AgentReasoningLevel
  supportedReasoningLevels: AgentReasoningLevel[]
  approvalPolicy: AgentApprovalPolicyState
  approvalModeDisabled: boolean
  modelSelectionDisabled: boolean
  reasoningSelectionDisabled: boolean
  onChange: (value: string) => void
  onAttachFiles: (files: File[]) => void
  onRemoveAttachment: (clientId: string) => void
  onRetryAttachment: (clientId: string) => void
  onPreviewAttachment: (attachment: AgentWorkspaceDraftAttachment) => void
  onPreviewQueuedAttachment: (attachment: import('#entities/agent').AgentAttachment) => void
  onLoadQueuedAttachment: (attachment: import('#entities/agent').AgentAttachment, signal?: AbortSignal) => Promise<Blob>
  onSend: (value: string, attachmentIds: string[]) => void
  onQueueTurn: (value: string, attachmentIds: string[]) => void
  onQueuedTurnEditChange: (value: string) => void
  onRemoveQueuedTurnEditAttachment: (attachmentId: string) => void
  onSaveQueuedTurnEdit: (attachmentIds: string[]) => void
  onCancelQueuedTurnEdit: () => void
  onBeginQueuedTurnEdit: (turnId: string) => void
  onDeleteQueuedTurn: (turnId: string) => void
  onMoveQueuedTurn: (
    turnId: string,
    targetTurnId: string,
    placement: AgentQueuedTurnMovePlacement,
  ) => Promise<boolean>
  onSteerQueuedTurn: (turnId: string) => void
  onResumeQueue: () => void
  onStop: () => void
  onModelChange: (modelId: string) => void
  onReasoningChange: (reasoningLevel: AgentReasoningLevel) => void
  onApprovalModeChange: (mode: AgentApprovalMode) => Promise<void>
  onResetResponseOptions: () => void
  onOpenSettings: () => void
  onReplaceResourceBinding: AgentWorkspaceProps['onReplaceResourceBinding']
  onRemoveResourceBinding: AgentWorkspaceProps['onRemoveResourceBinding']
  onRecoverResourceBinding?: AgentWorkspaceProps['onRecoverResourceBinding']
  onCancelResourceRecovery?: AgentWorkspaceProps['onCancelResourceRecovery']
  onExecuteSlashCommand?: AgentWorkspaceProps['onExecuteSlashCommand']
  onRetryProfileConnection?: AgentWorkspaceProps['onRetryProfileConnection']
  onCancelProfileConnection?: AgentWorkspaceProps['onCancelProfileConnection']
  onDismissProfileConnection?: AgentWorkspaceProps['onDismissProfileConnection']
  onContextCompressionPendingChange?: AgentWorkspaceProps['onContextCompressionPendingChange']
}) {
  const { t } = useTranslation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textAreaRef = useRef<GetRef<typeof Input.TextArea>>(null)
  const composerInputWrapRef = useRef<HTMLDivElement>(null)
  const focusedKeyRef = useRef<number | undefined>(undefined)
  const active = isActiveAgentRun(runStatus)
  const queueMode = active || queuedTurns.some(({ state }) => state === 'queued')
  const editing = Boolean(queuedTurnEdit)
  useEffect(() => {
    const saved = presentation?.selection
    if (!paneActive || !saved || saved.owner !== sessionKey) return
    const input = textAreaRef.current?.resizableTextArea?.textArea
    if (input) input.setSelectionRange(saved.start, saved.end, saved.direction)
  }, [paneActive, presentation, sessionKey])
  useEffect(() => {
    if (!focusKey || focusedKeyRef.current === focusKey || !paneActive || (disabled && (!active || editing))) return
    focusedKeyRef.current = focusKey
    textAreaRef.current?.focus({ preventScroll: true })
  }, [active, disabled, editing, focusKey, paneActive])
  const inputValue = queuedTurnEdit?.text ?? value
  const slashCommands = useAgentSlashCommands({
    value: inputValue,
    owner: sessionKey,
    editing,
    active: paneActive,
    containerRef: composerInputWrapRef,
    catalog: slashCandidates,
    availability: slashAvailability,
    onChange,
    onExecute: onExecuteSlashCommand,
  })
  const onNativeSlashBeforeInput = slashCommands.onNativeBeforeInput
  useEffect(() => {
    const container = composerInputWrapRef.current
    const handleBeforeInput = (event: Event) => onNativeSlashBeforeInput(event as InputEvent)
    container?.addEventListener('beforeinput', handleBeforeInput)
    return () => container?.removeEventListener('beforeinput', handleBeforeInput)
  }, [onNativeSlashBeforeInput])
  const inputHistoryNavigation = useAgentComposerHistory({
    sessionKey,
    value: inputValue,
    history: inputHistory,
    disabled: editing,
    onChange: (nextValue) => {
      slashCommands.suppressActivation()
      onChange(nextValue)
    },
  })
  const focusComposer = useCallback(() => {
    textAreaRef.current?.focus({ preventScroll: true })
  }, [])
  const editingTurn = queuedTurnEdit
    ? queuedTurns.find(({ id }) => id === queuedTurnEdit.turn_id)
    : undefined
  const retainedAttachments = editingTurn?.attachments.filter(({ id }) => (
    queuedTurnEdit?.retained_attachment_ids.includes(id)
  )) ?? []
  const rawSourceContext = editingTurn?.source_context
  // 旧连接来源说明不再作为草稿或附件；连接展示统一由持久化引用驱动。
  const effectiveSourceContext = rawSourceContext?.kind === 'workbench' || rawSourceContext?.kind === 'files' ? undefined : rawSourceContext
  const attachmentsPending = attachments.some(({ phase }) => phase !== 'ready')
  const unsupportedImages = !supportsImages && attachments.some(({ kind, phase }) => kind === 'image' && phase === 'ready')
  const attachmentInputDisabled = disabled || attachments.length + retainedAttachments.length >= 8
  const blocked = (editing ? disabled : submitDisabled)
    || attachmentsPending
    || unsupportedImages
    || slashCommands.state.level !== 'closed'
    || slashCommands.executing
  const submit = () => {
    if (!inputValue.trim() || blocked || runStatus === 'stopping') return
    inputHistoryNavigation.reset()
    const attachmentIds = attachments.flatMap(({ attachment }) => attachment ? [attachment.id] : [])
    if (editing) onSaveQueuedTurnEdit(attachmentIds)
    else if (queueMode) onQueueTurn(inputValue, attachmentIds)
    else onSend(inputValue, attachmentIds)
  }
  return (
    <div className={styles.composer} data-tour="agent-composer">
      <AgentQueuedTurnList
        turns={queuedTurns}
        queueState={queueState}
        disabled={disabled}
        canExecute={active && runStatus !== 'stopping' && !submitDisabled}
        resumeDisabled={queueExecutionBlocked}
        editingTurnId={queuedTurnEdit?.turn_id}
        onEdit={onBeginQueuedTurnEdit}
        onExecute={onSteerQueuedTurn}
        onDelete={onDeleteQueuedTurn}
        onMove={onMoveQueuedTurn}
        onResume={onResumeQueue}
      />
      <div ref={composerInputWrapRef} className={styles['composer-input-wrap']}>
        <AgentSlashCommandMenu
          controller={slashCommands}
          onFocusComposer={focusComposer}
        />
        <div className={styles['composer-input']}>
          <AgentProfileConnectionStatus
            state={profileConnection}
            onRetry={onRetryProfileConnection}
            onCancel={onCancelProfileConnection}
            onDismiss={onDismissProfileConnection}
          />
          {editing ? (
          <div className={styles['edit-status']}>
            <span><Pencil size={12} aria-hidden="true" />{t('agent.queue.editing')}</span>
            <Button type="text" size="small" disabled={disabled} onClick={onCancelQueuedTurnEdit}>
              {t('app.cancel')}
            </Button>
          </div>
        ) : null}
        {contextCompressionPending ? (
          <div className={styles['compression-pending']} role="status" aria-live="polite">
            <span className={styles['compression-pending-copy']}>
              <span className={styles['compression-pending-icon']} aria-hidden="true">
                <Minimize2 size={13} />
              </span>
              <span>
                <strong>{t('agent.composer.compressionPending')}</strong>
                <small>{t('agent.composer.compressionPendingHint')}</small>
              </span>
            </span>
            <Tooltip title={t('agent.composer.cancelCompression')}>
              <Button
                type="text"
                size="small"
                className={styles['compression-pending-dismiss']}
                aria-label={t('agent.composer.cancelCompression')}
                disabled={contextCompressionDisabled}
                icon={<X size={13} />}
                onClick={() => onContextCompressionPendingChange?.(false)}
              />
            </Tooltip>
          </div>
        ) : null}
        {resourceContexts.length > 0 || effectiveSourceContext || attachments.length > 0 || retainedAttachments.length > 0 ? (
          <div className={styles['composer-tray']}>
            {resourceContexts.map((resourceContext) => (
              <AgentResourceBindingControl
                key={`${sessionKey}:${agentResourceBindingKey(resourceContext.binding)}`}
                context={resourceContext}
                disabled={resourceChangeDisabled}
                sshProfileAssociationMode={sshProfileAssociationMode}
                onReplace={onReplaceResourceBinding}
                onRemove={() => onRemoveResourceBinding(resourceContext.binding.kind)}
                recoveryDisabled={resourceRecoveryDisabled}
                onRecover={onRecoverResourceBinding}
                onCancelRecovery={onCancelResourceRecovery}
              />
            ))}
            {effectiveSourceContext ? (
              <div className={styles['source-context']}>
                <Waypoints size={13} aria-hidden="true" />
                <span>{effectiveSourceContext.title}</span>
              </div>
            ) : null}
            {attachments.length > 0 ? (
              <div className={styles.attachments} role="list" aria-label={t('agent.attachments.title')}>
                {attachments.map((item) => item.origin ? (
                  <AgentTerminalReferenceCard key={item.client_id} origin={item.origin} listItem
                    disabled={disabled || item.phase === 'deleting'}
                    status={item.phase === 'ready' ? undefined : attachmentStateLabel(item, t)}
                    onPreview={() => onPreviewAttachment(item)}
                    onRemove={() => onRemoveAttachment(item.client_id)}
                    onRetry={item.phase === 'failed' ? () => onRetryAttachment(item.client_id) : undefined} />
                ) : (
                  <div key={item.client_id} className={styles.attachment} data-kind={item.kind} data-phase={item.phase} role="listitem">
                    {item.kind === 'image' ? (
                      <button
                        type="button"
                        className={styles['attachment-thumbnail']}
                        disabled={disabled || item.phase === 'deleting'}
                        aria-label={t('agent.attachments.previewName', { name: item.name })}
                        title={item.name}
                        onClick={() => onPreviewAttachment(item)}
                      >
                        <AgentAttachmentThumbnail
                          className={styles['attachment-thumbnail-media']}
                          source={item.file ? { kind: 'local', blob: item.file } : { kind: 'content', key: item.client_id,
                            load: signal => onLoadLocalAttachment?.(item.client_id, signal) ?? Promise.reject(new Error('AGENT_ATTACHMENT_UNAVAILABLE')) }}
                          alt={item.name}
                        />
                      </button>
                    ) : (
                      <span className={styles['attachment-icon']} aria-hidden="true">
                        <FileCode2 size={14} />
                      </span>
                    )}
                    <span className={styles['attachment-copy']}>
                      <strong title={item.name}>{item.name}</strong>
                      <small>{attachmentStateLabel(item, t)}</small>
                    </span>
                    {item.kind === 'text' && item.phase === 'ready' ? (
                      <Tooltip title={t('agent.attachments.preview')}>
                        <Button type="text" size="small" disabled={disabled} aria-label={t('agent.attachments.previewName', { name: item.name })} icon={<Eye size={13} />} onClick={() => onPreviewAttachment(item)} />
                      </Tooltip>
                    ) : null}
                    {item.phase === 'failed' ? (
                      <Tooltip title={t('app.retry')}>
                        <Button type="text" size="small" disabled={disabled} aria-label={t('agent.attachments.retryName', { name: item.name })} icon={<RefreshCw size={13} />} onClick={() => onRetryAttachment(item.client_id)} />
                      </Tooltip>
                    ) : null}
                    <Tooltip title={item.phase === 'uploading'
                      ? t('agent.attachments.cancel')
                      : t('app.remove')}>
                      <Button type="text" size="small" disabled={disabled || item.phase === 'deleting'} aria-label={t('agent.attachments.removeName', { name: item.name })} icon={<X size={13} />} onClick={() => onRemoveAttachment(item.client_id)} />
                    </Tooltip>
                  </div>
                ))}
              </div>
            ) : null}
            {retainedAttachments.map((attachment) => attachment.origin ? (
              <AgentTerminalReferenceCard key={attachment.id} origin={attachment.origin} disabled={disabled}
                onPreview={() => onPreviewQueuedAttachment(attachment)}
                onRemove={() => onRemoveQueuedTurnEditAttachment(attachment.id)} />
            ) : (
              <div key={attachment.id} className={styles.attachment} role="group" aria-label={attachment.original_name}>
                {attachment.kind === 'image' ? (
                  <button
                    type="button"
                    className={styles['attachment-thumbnail']}
                    aria-label={t('agent.attachments.previewName', { name: attachment.original_name })}
                    title={attachment.original_name}
                    onClick={() => onPreviewQueuedAttachment(attachment)}
                  >
                    <AgentAttachmentThumbnail
                      className={styles['attachment-thumbnail-media']}
                      source={{ kind: 'remote', attachment, load: onLoadQueuedAttachment }}
                      alt={attachment.original_name}
                    />
                  </button>
                ) : (
                  <span className={styles['attachment-icon']} aria-hidden="true"><FileCode2 size={14} /></span>
                )}
                <span className={styles['attachment-copy']}><strong title={attachment.original_name}>{attachment.original_name}</strong></span>
                {attachment.kind === 'text' ? <Tooltip title={t('agent.attachments.preview')}>
                  <Button type="text" size="small" aria-label={t('agent.attachments.previewName', { name: attachment.original_name })} icon={<Eye size={13} />} onClick={() => onPreviewQueuedAttachment(attachment)} />
                </Tooltip> : null}
                <Tooltip title={t('app.remove')}>
                  <Button type="text" size="small" aria-label={t('agent.attachments.removeName', { name: attachment.original_name })} icon={<X size={13} />} onClick={() => onRemoveQueuedTurnEditAttachment(attachment.id)} />
                </Tooltip>
              </div>
            ))}
          </div>
        ) : null}
        {unsupportedImages ? (
          <div className={styles['attachment-warning']} role="alert">{t('agent.attachments.imageModelUnsupported')}</div>
        ) : null}
        <Input.TextArea
          ref={textAreaRef}
          className={styles['composer-textarea']}
          variant="borderless"
          autoSize={{ minRows: 2, maxRows: 8 }}
          value={inputValue}
          disabled={disabled && (!active || editing)}
          placeholder={t(queueMode ? 'agent.composer.queuePlaceholder' : 'agent.composer.placeholder')}
          aria-expanded={slashCommands.state.level !== 'closed'}
          aria-controls={slashCommands.state.level === 'closed' ? undefined : `${slashCommands.menuId}-list`}
          aria-activedescendant={slashCommands.state.level === 'root' ? slashCommands.activeOptionId : undefined}
          aria-haspopup="listbox"
          onChange={(event) => {
            inputHistoryNavigation.reset()
            if (editing) onQueuedTurnEditChange(event.target.value)
            else slashCommands.onInputValueChange(event.target.value)
          }}
          onPointerDown={inputHistoryNavigation.reset}
          onCompositionStart={(event) => {
            event.currentTarget.dataset.agentComposing = 'true'
            inputHistoryNavigation.reset()
            slashCommands.suppressActivation()
          }}
          onCompositionEnd={(event) => { delete event.currentTarget.dataset.agentComposing }}
          onSelect={(event) => {
            const input = event.currentTarget
            if (presentation) presentation.selection = { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection, owner: sessionKey }
          }}
          onPaste={(event) => {
            slashCommands.suppressActivation()
            if (attachmentInputDisabled) return
            const files = clipboardAttachmentFiles(event.clipboardData)
            if (files.length === 0) return
            event.preventDefault()
            onAttachFiles(files)
          }}
          onKeyDown={(event) => {
            if (slashCommands.onTextareaKeyDown(event)) return
            inputHistoryNavigation.onKeyDown(event)
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
              event.preventDefault()
              submit()
            }
          }}
        />
        <div className={styles['composer-actions']}>
          <div className={styles['composer-secondary-actions']}>
            <IntegrationSourcePicker sessionKey={sessionKey} read={onReadIntegrations} change={onChangeIntegration} disabled={disabled} active={paneActive} />
            <LocalDirectoryPicker sessionKey={sessionKey} read={onReadLocalDirectory} change={onChangeLocalDirectory} disabled={disabled} running={active} active={paneActive} />
            <>
                <input
                  ref={fileInputRef}
                  className={styles['file-input']}
                  type="file"
                  multiple
                  tabIndex={-1}
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? [])
                    event.currentTarget.value = ''
                    if (files.length > 0) onAttachFiles(files)
                  }}
                />
                <Tooltip title={t('agent.attachments.add')}>
                  <Button
                    type="text"
                    className={uiStyles['icon-action']}
                    aria-label={t('agent.attachments.add')}
                    icon={<Paperclip size={15} />}
                    disabled={attachmentInputDisabled}
                    onClick={() => fileInputRef.current?.click()}
                  />
                </Tooltip>
            </>
            <AgentApprovalModeControl
              policy={approvalPolicy}
              disabled={approvalModeDisabled || approvalPolicy.status === 'ready' && approvalPolicy.readOnly === true}
              onChange={onApprovalModeChange}
            />
          </div>
          <div className={styles['composer-primary-actions']}>
            <AgentResponseOptionsMenu
              models={models}
              selectedModelId={selectedModelId}
              fallbackModelName={selectedModelName}
              fallbackModelAlias={selectedModelAlias}
              fallbackProviderName={selectedProviderName}
              selectedReasoningLevel={selectedReasoningLevel}
              supportedReasoningLevels={supportedReasoningLevels}
              defaultModelId={defaultModelId}
              responseOptionsOverridden={responseOptionsOverridden}
              modelSelectionDisabled={modelSelectionDisabled}
              reasoningSelectionDisabled={reasoningSelectionDisabled}
              onModelChange={onModelChange}
              onReasoningChange={onReasoningChange}
              onReset={onResetResponseOptions}
              onOpenSettings={onOpenSettings}
            />
            {active && !editing ? (
              <Tooltip title={t('agent.composer.stop')}>
                <Button className={styles['composer-stop']} danger aria-label={t('agent.composer.stop')} icon={<Square size={12} fill="currentColor" />} disabled={stopDisabled} onClick={onStop} />
              </Tooltip>
            ) : null}
            <Tooltip title={t(editing ? 'app.save' : queueMode ? 'agent.composer.queue' : 'agent.composer.send')}>
              <Button
                type="primary"
                className={styles['composer-submit']}
                aria-label={t(editing ? 'app.save' : queueMode ? 'agent.composer.queue' : 'agent.composer.send')}
                icon={editing ? <Check size={15} /> : queueMode ? <CornerDownLeft size={15} /> : <ArrowUp size={16} />}
                disabled={blocked || !inputValue.trim() || runStatus === 'stopping'}
                onClick={submit}
              />
            </Tooltip>
          </div>
        </div>
        </div>
      </div>
    </div>
  )
})

function attachmentStateLabel(
  attachment: AgentWorkspaceDraftAttachment,
  t: (key: string, options?: Record<string, unknown>) => string,
) {
  if (attachment.phase === 'uploading') return t('agent.attachments.uploading')
  if (attachment.phase === 'deleting') return t('agent.attachments.deleting')
  if (attachment.phase === 'failed') {
    return t(`agent.attachments.error.${attachment.error_code ?? 'unknown'}`, {
      defaultValue: t('agent.attachments.error.unknown'),
    })
  }
  return t('agent.attachments.size', { size: formatAttachmentBytes(attachment.size_bytes) })
}

function formatAttachmentBytes(value: number) {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${Math.ceil(value / 1024)} KiB`
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`
}

function clipboardAttachmentFiles(clipboardData: DataTransfer) {
  const itemFiles = Array.from(clipboardData.items)
    .filter((item) => item.kind === 'file')
    .flatMap((item) => {
      const file = item.getAsFile()
      return file ? [file] : []
    })
  const files = itemFiles.length > 0
    ? itemFiles
    : Array.from(clipboardData.files)
  return files.map(normalizeClipboardAttachmentName)
}

function normalizeClipboardAttachmentName(file: File, index: number) {
  if (file.name.trim()) return file
  const normalizedMIMEType = file.type.trim().toLowerCase()
  const extension = clipboardAttachmentExtension(normalizedMIMEType)
  const baseName = normalizedMIMEType.startsWith('image/') ? 'pasted-image' : 'pasted-attachment'
  const suffix = index === 0 ? '' : `-${index + 1}`
  return new File([file], `${baseName}${suffix}${extension}`, {
    type: file.type,
    lastModified: file.lastModified,
  })
}

function clipboardAttachmentExtension(mimeType: string) {
  switch (mimeType) {
    case 'image/png': return '.png'
    case 'image/jpeg': return '.jpg'
    case 'image/webp': return '.webp'
    case 'text/plain': return '.txt'
    default: return ''
  }
}
