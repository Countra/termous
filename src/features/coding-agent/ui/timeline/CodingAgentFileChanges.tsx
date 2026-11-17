import { useMemo, useState } from 'react'
import { Button, Modal, Pagination } from 'antd'
import { FileDiff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { modalSurfaceStyles, SelectControl } from '#shared/ui'
import { codingAgentDiffCounts, codingAgentDiffLines } from '../../model/timeline'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentFileChanges({ files, truncated = false }: { files: NonNullable<CodingAgentItem['files']>; truncated?: boolean }) {
  const { t } = useTranslation(), [selected, setSelected] = useState<number>(), [page, setPage] = useState(1)
  const file = selected === undefined ? undefined : files[selected]
  const lines = useMemo(() => file ? codingAgentDiffLines(file.diff) : [], [file])
  const counts = useMemo(() => files.map(value => codingAgentDiffCounts(value.diff)), [files])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(lines.length / 150)))
  const open = (index: number) => { setSelected(index); setPage(1) }
  return <>
    <section className={styles.changes} aria-label={t('codingAgent.fileChange')}>
      <div className={styles['changes-heading']}><FileDiff size={18} /><strong>{t('codingAgent.changedFiles', { count: files.length })}</strong><Button size="small" onClick={() => open(0)}>{t('codingAgent.viewChanges')}</Button></div>
      {files.map((value, index) => <button key={`${index}:${value.path}`} type="button" className={styles['file-row']} onClick={() => open(index)}><span title={value.path}>{value.path}</span>{!truncated && !!(counts[index].added || counts[index].removed) && <span className={styles.counts}><i>+{counts[index].added}</i><b>−{counts[index].removed}</b></span>}</button>)}
      {truncated && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
    </section>
    {file && <Modal open title={t('codingAgent.viewChanges')} width={960} rootClassName={modalSurfaceStyles.root} footer={null} onCancel={() => setSelected(undefined)}>
      <SelectControl className={styles['file-select']} aria-label={t('codingAgent.fileChange')} value={selected} options={files.map((value, index) => ({ value: index, label: value.path }))} onChange={open} />
      {truncated && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
      <div className={styles.diff} tabIndex={0} role="region" aria-label={file.path}>
        {lines.slice((currentPage - 1) * 150, currentPage * 150).map((line, index) => <div key={index} data-kind={line.kind}><code>{line.text || ' '}</code></div>)}
      </div>
      {lines.length > 150 && <Pagination size="small" simple current={currentPage} total={lines.length} pageSize={150} showSizeChanger={false} onChange={setPage} />}
    </Modal>}
  </>
}
