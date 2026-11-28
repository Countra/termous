import { useEffect, useId, useMemo, useState } from 'react'
import { Button, Modal, Pagination } from 'antd'
import { FileDiff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { FileHistory } from '../../model/fileChanges'
import type { CodingAgentFileDiff } from '#common/coding-agent'
import { DisclosureIcon, modalSurfaceStyles, SelectControl } from '#shared/ui'
import { codingAgentDiffCounts, codingAgentDiffLines } from '../../model/timeline'
import type { CodingAgentMessageContext } from './messageContext'
import styles from './CodingAgentTimeline.module.scss'

const previewCount = 3

export function CodingAgentFileChanges({ files, filesOmitted, preview, api, scope, session }: Pick<CodingAgentMessageContext, 'api' | 'scope' | 'session'> & {
  files: FileHistory[]; filesOmitted: boolean; preview?: (path: string) => void
}) {
  const { t } = useTranslation(), [selected, setSelected] = useState<string>(), [edit, setEdit] = useState(0), [page, setPage] = useState(1)
  const listId = useId()
  const [expanded, setExpanded] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [detail, setDetail] = useState<{ key: string; value?: CodingAgentFileDiff }>()
  const visibleFiles = useMemo(() => expanded ? files : files.slice(0, previewCount), [expanded, files])
  const file = files.find(entry => entry.path === selected)
  const change = file?.edits[edit]
  const { source_id, generation } = scope
  const { itemId, turnId, index, path } = change ?? {}
  const key = change?.truncated && api.fileDiff
    ? JSON.stringify([source_id, generation, session, turnId, itemId, index, path, attempt]) : undefined
  const result = key && detail?.key === key ? detail : undefined
  const diff = result?.value?.diff ?? change?.diff
  const loadingDiff = !!key && !result
  const failedDiff = !!result && !result.value
  const truncated = result?.value?.truncated ?? change?.truncated

  useEffect(() => {
    if (!key || itemId === undefined || turnId === undefined || index === undefined || !api.fileDiff) return
    const controller = new AbortController()
    void api.fileDiff({ source_id, generation }, session, turnId, itemId, index, controller.signal).then(value => {
      if (!controller.signal.aborted) setDetail(value.path === path ? { key, value } : { key })
    }).catch(() => {
      if (!controller.signal.aborted) setDetail({ key })
    })
    return () => controller.abort()
  }, [api, key, source_id, generation, session, turnId, itemId, index, path])

  const lines = useMemo(() => diff ? codingAgentDiffLines(diff) : [], [diff])
  const counts = useMemo(() => visibleFiles.map(value => value.truncated || value.edits.length !== 1 ? undefined : codingAgentDiffCounts(value.edits[0].diff)), [visibleFiles])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(lines.length / 150)))
  const open = (path: string) => { setSelected(path); setEdit(0); setPage(1); setAttempt(value => value + 1); setDetail(undefined) }
  return <>
    <section className={styles.changes} aria-label={t('codingAgent.fileChange')}>
      <div className={styles['changes-heading']}><FileDiff size={18} /><strong>{t('codingAgent.changedFiles', { count: files.length })}</strong><Button size="small" onClick={() => open(files[0].path)}>{t('codingAgent.viewChanges')}</Button></div>
      <div id={listId}>{visibleFiles.map((value, index) => <button key={value.path} type="button" className={styles['file-row']} onClick={() => open(value.path)}><span>{value.path}</span>{counts[index] && !!(counts[index].added || counts[index].removed) && <span className={styles.counts}><i>+{counts[index].added}</i><b>−{counts[index].removed}</b></span>}{value.edits.length > 1 && <small>{t('codingAgent.editCount', { count: value.edits.length })}</small>}</button>)}</div>
      {files.length > previewCount && <button type="button" className={styles['files-toggle']} aria-controls={listId} aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
        <DisclosureIcon direction={expanded ? 'up' : 'down'} size={13} />
        {expanded ? t('codingAgent.collapseFiles') : t('codingAgent.moreFiles', { count: files.length - previewCount })}
      </button>}
      {filesOmitted && <small className={styles.notice}>{t('codingAgent.fileListOmitted')}</small>}
      {!api.fileDiff && files.some(entry => entry.truncated) && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
    </section>
    {file && <Modal open title={t('codingAgent.viewChanges')} width={960} rootClassName={modalSurfaceStyles.root} footer={null}
      onCancel={() => { setSelected(undefined); setDetail(undefined) }}>
      {preview && <Button type="text" onClick={() => preview(file.path)}>{t('codingAgent.openFileReference')}</Button>}
      <SelectControl className={styles['file-select']} aria-label={t('codingAgent.fileChange')} value={selected} options={files.map(value => ({ value: value.path, label: value.path }))} onChange={open} />
      {file.edits.length > 1 && <SelectControl className={styles['file-select']} aria-label={t('codingAgent.editStep')} value={edit} options={file.edits.map((_, index) => ({ value: index, label: t('codingAgent.editNumber', { number: index + 1 }) }))} onChange={index => { setEdit(index); setPage(1); setDetail(undefined) }} />}
      {loadingDiff && <small role="status" className={styles.notice}>{t('codingAgent.loadingFileDiff')}</small>}
      {failedDiff && <div role="status" className={styles.notice}>
        {t('codingAgent.fileDiffUnavailable')} <Button type="link" size="small" onClick={() => setAttempt(value => value + 1)}>{t('codingAgent.retry')}</Button>
      </div>}
      {!loadingDiff && !failedDiff && truncated && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
      <div className={styles.diff} tabIndex={0} role="region" aria-label={file.path} aria-busy={loadingDiff}>
        {lines.slice((currentPage - 1) * 150, currentPage * 150).map((line, index) => <div key={index} data-kind={line.kind}><code>{line.text || ' '}</code></div>)}
      </div>
      {lines.length > 150 && <Pagination size="small" simple current={currentPage} total={lines.length} pageSize={150} showSizeChanger={false} onChange={setPage} />}
    </Modal>}
  </>
}
