import { ArrowDown, Bot, FileCode2, Image, LoaderCircle, UserRound, Waypoints } from 'lucide-react'
import { Button, Tooltip } from 'antd'
import { memo, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  isActiveAgentRun,
  type AgentWorkspaceMessage,
  type AgentImageLoader,
  type AgentWorkspaceRunStatus,
} from '../model/types.ts'
import type { AgentAttachment } from '#entities/agent'
import { AgentAttachmentThumbnail } from './AgentAttachmentThumbnail.tsx'
import { AgentTerminalReferenceCard } from './AgentTerminalReferenceCard.tsx'
import { AgentAssistantContent, type AgentProcessActions } from './AgentAssistantContent.tsx'
import { AgentTurnUsage } from './AgentTurnUsage.tsx'
import { AgentMessageFailure } from './AgentMessageFailure.tsx'
import { AgentMessageActions } from './AgentMessageActions.tsx'
import { AgentMessageResources } from './AgentMessageResources.tsx'
import { AgentVirtualViewport } from './AgentVirtualPart.tsx'
import { agentMessageImageCatalogs } from '../model/agentImageResources.ts'
import { useAgentConversationScroll } from '../model/useAgentConversationScroll.ts'
import { useAgentConversationNavigation, type AgentNavigationProps } from '../model/useAgentConversationNavigation.ts'
import { AgentConversationNavigation } from './AgentConversationNavigation.tsx'
import styles from './AgentConversation.module.scss'

interface AgentConversationProps extends AgentNavigationProps, AgentProcessActions {
  conversationError?: string
  onRetryConversation?: () => Promise<void>
  onLoadMessageText?: (id: string) => Promise<string>
  onLoadOlder?: () => Promise<void>
  onLoadNewer?: () => Promise<void>
  onLoadLatest?: () => Promise<void>
  active?: boolean
  presentation?: import('../model/types.ts').AgentWorkspacePresentation
  onPrompt?: (text: string) => void
  messages: AgentWorkspaceMessage[]
  runStatus: AgentWorkspaceRunStatus
  loading: boolean
  sessionKey: string
  showTurnTokenUsage?: boolean
  onPreviewAttachment?: (attachment: AgentAttachment) => void
  onLoadAttachmentContent?: (attachment: AgentAttachment, signal?: AbortSignal, variant?: 'thumbnail') => Promise<Blob>
  onLoadFileReview?: import('#shared/file-review').FileHistoryLoader
  onLoadToolImage?: AgentImageLoader
}

const ignoreAttachmentPreview = () => undefined

export const AgentConversation = memo(function AgentConversation(props: AgentConversationProps) {
  return <AgentConversationSession key={props.sessionKey} {...props} />
})

function AgentConversationSession({
  onLoadProcess, onReleaseProcess, onLoadFinalText, conversationError, onRetryConversation,
  onLoadMessageText,
  onLoadOlder,
  onLoadNewer,
  onLoadLatest,
  active = true,
  presentation,
  onPrompt,
  messages,
  runStatus,
  loading,
  sessionKey,
  showTurnTokenUsage = true,
  onPreviewAttachment = ignoreAttachmentPreview,
  onLoadAttachmentContent,
  onLoadFileReview,
  onLoadToolImage,
  ...navigationProps
}: AgentConversationProps) {
  const { t } = useTranslation()
  const { viewportRef, contentRef, showJumpToLatest, preserveAnchor, resume, scrollEvents, pause, navigateToMessage } = useAgentConversationScroll({ active, sessionKey, presentation, content: messages })
  const navigation = useAgentConversationNavigation(navigationProps, messages, active, pause, navigateToMessage)
  const [historyLoading, setHistoryLoading] = useState(false)
  const loadHistory = async (load?: () => Promise<void>) => {
    if (!load || historyLoading) return
    preserveAnchor()
    setHistoryLoading(true)
    try { await load() } finally { setHistoryLoading(false) }
  }

  const empty = !loading && messages.length === 0

  return (
    <div ref={navigation.shellRef} className={`${styles['conversation-shell']} ${navigation.enabled ? styles['has-navigation'] : ''}`}>
      <div
        ref={viewportRef}
        className={styles.conversation}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-busy={runStatus === 'queued' || runStatus === 'starting' || runStatus === 'running'}
        {...scrollEvents}
        onWheel={event => { navigation.cancel(); scrollEvents.onWheel(event) }}
        onPointerDown={event => { navigation.cancel(); scrollEvents.onPointerDown(event) }}
        onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) navigation.cancel(); scrollEvents.onKeyDown(event) }}
        onTouchStart={event => { navigation.cancel(); scrollEvents.onTouchStart(event) }}
      >
        <div ref={contentRef} className={empty ? styles['empty-content'] : undefined}>
        {conversationError ? <div role="alert"><span>{t('agent.process.failed')}</span><Button type="text" onClick={() => void onRetryConversation?.()}>{t('agent.process.retry')}</Button></div> : null}
        {onLoadOlder && <Button type="text" loading={historyLoading} onClick={() => { void loadHistory(onLoadOlder) }}>{t('agent.conversation.loadOlder')}</Button>}
        {empty ? (
          <div className={styles['conversation-empty']}>
            <span><Bot size={21} aria-hidden="true" /></span>
            <h2>{t('agent.empty.title')}</h2>
            <p>{t('agent.empty.description')}</p>
            {onPrompt && <div className={styles['empty-prompts']}>
              {['diagnose', 'logs', 'deploy'].map(key => <button type="button" key={key} onClick={() => onPrompt(t(`agent.empty.prompts.${key}.text`))}>
                <strong>{t(`agent.empty.prompts.${key}.title`)}</strong><span>{t(`agent.empty.prompts.${key}.description`)}</span>
              </button>)}
            </div>}
          </div>
        ) : (
          <AgentVirtualViewport viewport={viewportRef}><AgentMessageStack
            onLoadProcess={onLoadProcess} onReleaseProcess={onReleaseProcess} onLoadFinalText={onLoadFinalText}
            presentation={presentation} sessionKey={sessionKey} onBeforeLayout={preserveAnchor}
            onLoadMessageText={onLoadMessageText}
            messages={messages}
            runStatus={runStatus}
            showTurnTokenUsage={showTurnTokenUsage}
            onPreviewAttachment={onPreviewAttachment}
            onLoadAttachmentContent={onLoadAttachmentContent}
            onLoadToolImage={onLoadToolImage} onLoadFileReview={onLoadFileReview}
          /></AgentVirtualViewport>
        )}
        {onLoadNewer && <Button type="text" loading={historyLoading} onClick={() => { void loadHistory(onLoadNewer) }}>{t('agent.conversation.loadNewer')}</Button>}
        </div>
      </div>
      {navigation.enabled && <AgentConversationNavigation {...navigationProps} viewport={viewportRef}
        messageWindowKey={`${messages[0]?.id ?? ''}:${messages[messages.length - 1]?.id ?? ''}`}
        onNavigate={entry => { void navigation.navigate(entry) }} busy={navigation.pending} error={navigation.failed} onRetry={navigation.retry} />}
      {showJumpToLatest && !empty ? (
        <Tooltip title={t('agent.conversation.jumpToLatest')}>
          <Button
            type="text"
            className={styles['jump-to-latest']}
            aria-label={t('agent.conversation.jumpToLatest')}
            icon={<ArrowDown size={16} />}
            onClick={async () => {
              if (onLoadLatest) await onLoadLatest()
              resume()
            }}
          />
        </Tooltip>
      ) : null}
    </div>
  )
}

const AgentMessageStack = memo(function AgentMessageStack({
  onLoadProcess, onReleaseProcess, onLoadFinalText, presentation, sessionKey, onBeforeLayout,
  onLoadMessageText,
  messages,
  runStatus,
  showTurnTokenUsage,
  onPreviewAttachment,
  onLoadAttachmentContent,
  onLoadFileReview,
  onLoadToolImage,
}: AgentProcessActions & {
  presentation?: import('../model/types.ts').AgentWorkspacePresentation
  sessionKey: string
  onBeforeLayout: (automatic?: boolean) => void
  onLoadMessageText?: (id: string) => Promise<string>
  messages: AgentWorkspaceMessage[]
  runStatus: AgentWorkspaceRunStatus
  showTurnTokenUsage: boolean
  onPreviewAttachment: (attachment: AgentAttachment) => void
  onLoadAttachmentContent?: (attachment: AgentAttachment, signal?: AbortSignal, variant?: 'thumbnail') => Promise<Blob>
  onLoadFileReview?: import('#shared/file-review').FileHistoryLoader
  onLoadToolImage?: AgentImageLoader
}) {
  const { t } = useTranslation()
  const assistantPlaceholderId = currentAssistantPlaceholderId(messages)
  const messagesWithImages = useMemo(() => agentMessageImageCatalogs(messages), [messages])
  const hasAssistantPlaceholder = assistantPlaceholderId !== undefined
  const assistantPlaceholderStatus = isActiveAgentRun(runStatus) ? runStatus : undefined
  return (
    <div className={styles['message-stack']}>
      {messagesWithImages.map(({ message, images }) => (
        <article key={message.id} data-agent-message={message.id} data-agent-sequence={message.sequence} data-agent-role={message.role} className={`${styles.message} ${styles[`is-${message.role}`]}`}>
          <header>
            <Tooltip title={t(message.role === 'user' ? 'agent.message.you' : 'agent.message.agent')}>
              <span className={styles['message-avatar']} role="img" aria-label={t(message.role === 'user' ? 'agent.message.you' : 'agent.message.agent')}>
                {message.role === 'user' ? <UserRound size={15} aria-hidden="true" /> : <Bot size={17} aria-hidden="true" />}
              </span>
            </Tooltip>
          </header>
          <div className={styles['message-content']}>
            {message.role === 'user' && message.resources?.length ? (
              <AgentMessageResources resources={message.resources} />
            ) : null}
            {message.source_context ? (
              <div className={styles['message-source']}><Waypoints size={12} />{message.source_context.title}</div>
            ) : null}
            {onLoadAttachmentContent && message.attachments.some(({ kind }) => kind === 'image') ? (
              <div className={styles['message-images']}>
                {message.attachments.filter(({ kind }) => kind === 'image').map((attachment) => (
                  <button
                    key={attachment.id}
                    type="button"
                    className={styles['message-image']}
                    aria-label={t('agent.attachments.previewName', { name: attachment.original_name })}
                    title={attachment.original_name}
                    onClick={() => onPreviewAttachment(attachment)}
                  >
                    <AgentAttachmentThumbnail
                      className={styles['message-image-media']}
                      source={{ kind: 'remote', attachment, load: onLoadAttachmentContent }}
                      alt={attachment.original_name}
                    />
                  </button>
                ))}
              </div>
            ) : null}
            <AgentAssistantContent message={message} sessionKey={sessionKey} presentation={presentation} onBeforeLayout={onBeforeLayout}
              onLoadProcess={onLoadProcess} onReleaseProcess={onReleaseProcess} images={message.role === 'assistant' ? images : undefined}
              onLoadToolImage={onLoadToolImage} onLoadFileReview={onLoadFileReview} />
            {message.attachments.some((attachment) => attachment.kind !== 'image' || !onLoadAttachmentContent) ? (
              <div className={styles['message-attachments']}>
                {message.attachments.filter((attachment) => attachment.kind !== 'image' || !onLoadAttachmentContent).map((attachment) => attachment.origin ? (
                  <AgentTerminalReferenceCard key={attachment.id} origin={attachment.origin} onPreview={() => onPreviewAttachment(attachment)} />
                ) : (
                  <button key={attachment.id} type="button" onClick={() => onPreviewAttachment(attachment)}>
                    {attachment.kind === 'image' ? <Image size={13} /> : <FileCode2 size={13} />}
                    <span>{attachment.original_name}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {message.id === assistantPlaceholderId && assistantPlaceholderStatus ? (
              <span className={styles['streaming-state']}>
                <LoaderCircle size={14} />
                {t(`agent.status.${assistantPlaceholderStatus}`)}
              </span>
            ) : null}
            {message.status === 'failed' || message.status === 'interrupted' || message.status === 'interrupted_by_steer' ? (
              <AgentMessageFailure message={message} />
            ) : null}
          </div>
          <AgentMessageActions message={message} onLoadMessageText={onLoadMessageText} onLoadFinalText={onLoadFinalText} />
          {showTurnTokenUsage
            && message.role === 'assistant'
            && message.status !== 'streaming'
            && message.usage
            && message.usage.total_tokens > 0 ? (
            <AgentTurnUsage usage={message.usage} requests={message.request_usage} />
          ) : null}
        </article>
      ))}
      {!hasAssistantPlaceholder && (runStatus === 'starting' || runStatus === 'queued') ? (
        <div className={styles['run-pending']}><LoaderCircle size={14} />{t(`agent.status.${runStatus}`)}</div>
      ) : null}
    </div>
  )
})

function isEmptyStreamingAssistant(message: AgentWorkspaceMessage) {
  return message.role === 'assistant'
    && message.status === 'streaming'
    && message.parts.length === 0
}

function currentAssistantPlaceholderId(messages: AgentWorkspaceMessage[]) {
  const latestMessage = messages[messages.length - 1]
  return latestMessage && isEmptyStreamingAssistant(latestMessage) ? latestMessage.id : undefined
}
