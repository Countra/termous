import { useEffect, useState, type ComponentProps } from 'react'
import { Segmented } from 'antd'
import { useTranslation } from 'react-i18next'
import { CodingAgentWorkspace, CodingWorkbenchInbox } from '#features/coding-agent'
import type { InboxGateway, InboxSnapshot, InboxTarget, InboxTaskDraft } from '#common/coding-workbench'
import styles from './CodingAgentPage.module.scss'

type Props = ComponentProps<typeof CodingAgentWorkspace> & {
  inbox: InboxGateway
  generation?: string
  inboxIntent?: InboxTarget
  drafts?: Map<string, InboxTaskDraft>
  snapshot?: InboxSnapshot
  readError?: string
  refresh: () => void
}

export function CodingAgentPage({ inbox, generation, inboxIntent, snapshot, readError, refresh, drafts, ...local }: Props) {
  const zh = useTranslation().i18n.language.startsWith('zh')
  const [view, setView] = useState('local')
  useEffect(() => { setView('local') }, [local.target])
  useEffect(() => { if (inboxIntent) setView('inbox') }, [inboxIntent])
  const remote = !!generation && view === 'inbox'
  const count = snapshot?.cards.filter(card => card.status === 'pending').length || 0
  return <div className={styles.page}>
    {generation && <Segmented className={styles.switcher} value={remote ? 'inbox' : 'local'} onChange={setView} options={[
      { value: 'local', label: zh ? '本机' : 'This device' },
      { value: 'inbox', label: (zh ? '跨设备工作台' : 'Device workbench') + (count ? ' · ' + count : '') },
    ]} />}
    <div className={styles.surface} hidden={remote}><CodingAgentWorkspace {...local} /></div>
    {remote && <div className={styles.surface}><CodingWorkbenchInbox key={generation} gateway={inbox} generation={generation}
      snapshot={snapshot} readError={readError} refresh={refresh} target={inboxIntent} drafts={drafts} /></div>}
  </div>
}
