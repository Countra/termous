import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Folder, FolderSearch, Inbox, MessageSquare, MessagesSquare, Send } from 'lucide-react'
import { WorkspaceEmptyState } from '#shared/ui'
import styles from './CodingWorkbenchInbox.module.scss'

const icons = {
  noProjects: Folder,
  chooseProject: FolderSearch,
  noPending: Inbox,
  noProjectPending: Inbox,
  noSessions: MessagesSquare,
  noMessages: MessageSquare,
  unavailableSession: MessageSquare,
  noDeliveries: Send,
}

export function InboxEmptyState({ state, action }: { state: keyof typeof icons; action?: ReactNode }) {
  const { t } = useTranslation()
  const Icon = icons[state]
  return <WorkspaceEmptyState className={styles['empty-state']} icon={<Icon size={23} strokeWidth={1.65} aria-hidden="true" />}
    title={t(`codingAgent.workbench.${state}`)} description={t(`codingAgent.workbench.${state}Hint`)} action={action} />
}
