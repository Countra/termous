import { useId, useMemo, useState } from 'react'
import { Button, Modal, Pagination } from 'antd'
import { FileDiff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { FileHistory } from '../../model/fileChanges'
import { DisclosureIcon, modalSurfaceStyles, SelectControl } from '#shared/ui'
import { codingAgentDiffCounts, codingAgentDiffLines } from '../../model/timeline'
import styles from './CodingAgentTimeline.module.scss'

const previewCount = 3

export function CodingAgentFileChanges({ files, preview }: { files: FileHistory[]; preview?: (path:string)=>void }) {
  const { t } = useTranslation(), [selected, setSelected] = useState<string>(), [edit, setEdit] = useState(0), [page, setPage] = useState(1)
  const listId = useId()
  const [expanded, setExpanded] = useState(false)
  const visibleFiles = useMemo(() => expanded ? files : files.slice(0, previewCount), [expanded, files])
  const file = files.find(entry => entry.path === selected), diff = file?.edits[edit]?.diff
  const lines = useMemo(() => diff ? codingAgentDiffLines(diff) : [], [diff])
  const counts = useMemo(() => visibleFiles.map(value => value.truncated || value.edits.length !== 1 ? undefined : codingAgentDiffCounts(value.edits[0].diff)), [visibleFiles])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(lines.length / 150)))
  const open = (path: string) => { setSelected(path); setEdit(0); setPage(1) }
  return <>
    <section className={styles.changes} aria-label={t('codingAgent.fileChange')}>
      <div className={styles['changes-heading']}><FileDiff size={18} /><strong>{t('codingAgent.changedFiles', { count: files.length })}</strong><Button size="small" onClick={() => open(files[0].path)}>{t('codingAgent.viewChanges')}</Button></div>
      <div id={listId}>{visibleFiles.map((value, index) => <button key={value.path} type="button" className={styles['file-row']} onClick={() => open(value.path)}><span>{value.path}</span>{counts[index] && !!(counts[index].added || counts[index].removed) && <span className={styles.counts}><i>+{counts[index].added}</i><b>−{counts[index].removed}</b></span>}{value.edits.length > 1 && <small>{t('codingAgent.editCount', { count: value.edits.length })}</small>}</button>)}</div>
      {files.length > previewCount && <button type="button" className={styles['files-toggle']} aria-controls={listId} aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
        <DisclosureIcon direction={expanded ? 'up' : 'down'} size={13} />
        {expanded ? t('codingAgent.collapseFiles') : t('codingAgent.moreFiles', { count: files.length - previewCount })}
      </button>}
      {files.some(entry => entry.truncated) && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
    </section>
    {file && <Modal open title={t('codingAgent.viewChanges')} width={960} rootClassName={modalSurfaceStyles.root} footer={null} onCancel={() => setSelected(undefined)}>
      {preview && <Button type="text" onClick={() => preview(file.path)}>{t('codingAgent.openFileReference')}</Button>}
      <SelectControl className={styles['file-select']} aria-label={t('codingAgent.fileChange')} value={selected} options={files.map(value => ({ value: value.path, label: value.path }))} onChange={open} />
      {file.edits.length > 1 && <SelectControl className={styles['file-select']} aria-label={t('codingAgent.editStep')} value={edit} options={file.edits.map((_, index) => ({ value: index, label: t('codingAgent.editNumber', { number: index + 1 }) }))} onChange={index => { setEdit(index); setPage(1) }} />}
      {file.truncated && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
      <div className={styles.diff} tabIndex={0} role="region" aria-label={file.path}>
        {lines.slice((currentPage - 1) * 150, currentPage * 150).map((line, index) => <div key={index} data-kind={line.kind}><code>{line.text || ' '}</code></div>)}
      </div>
      {lines.length > 150 && <Pagination size="small" simple current={currentPage} total={lines.length} pageSize={150} showSizeChanger={false} onChange={setPage} />}
    </Modal>}
  </>
}
