import { useMemo, useState } from 'react'
import { Pagination } from 'antd'
import type { CodingAgentItem } from '#common/coding-agent'
import { codingAgentDiffLines } from '../../model/timeline'
import styles from './CodingAgentTimeline.module.scss'
import activity from './CodingAgentActivity.module.scss'

type FileChange = NonNullable<CodingAgentItem['files']>[number]

export function CodingAgentInlineDiff({ file, truncated }: { file: FileChange; truncated?: boolean }) {
  const [page, setPage] = useState(1)
  const lines = useMemo(() => codingAgentDiffLines(file.diff), [file.diff])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(lines.length / 150)))
  return <div className={activity.output}><div className={activity.caption}>
    <span>{file.path}</span>{!truncated && file.diff && <span className={styles.counts}><i>+{lines.filter(line => line.kind === 'add').length}</i><b>−{lines.filter(line => line.kind === 'remove').length}</b></span>}
  </div>{file.diff && <div className={`${styles.diff} ${activity.patch}`} tabIndex={0} role="region" aria-label={file.path}>
    {lines.slice((currentPage - 1) * 150, currentPage * 150).map((line, i) => <div key={i} data-kind={line.kind}><span aria-hidden="true" className={activity.gutter}>{line.number}</span><code>{line.text || ' '}</code></div>)}
  </div>}{lines.length > 150 && <Pagination size="small" simple current={currentPage} total={lines.length} pageSize={150} showSizeChanger={false} onChange={setPage} />}</div>
}
