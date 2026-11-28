import { FileText, Folder } from 'lucide-react'
import { CodingAgentFileLink } from './CodingAgentFileLink'
import type { MentionedFile } from '../../model/userMessage'
import styles from './CodingAgentAttachment.module.scss'

export function CodingAgentPathAttachment({ name, path, kind }: MentionedFile) {
  const Icon = kind === 'directory' ? Folder : FileText
  return <CodingAgentFileLink path={path} title={path} kind={kind} className={styles.file}>
    <Icon size={16} aria-hidden="true" /><span>{name}</span>
  </CodingAgentFileLink>
}
