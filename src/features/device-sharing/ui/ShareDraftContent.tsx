import { Button, Segmented } from 'antd'
import { FileInput, FileText, Files, FolderOpen, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { deviceShareTextBytes, type DeviceShareFileKind, type DeviceShareSelection } from '#common/contracts'
import { formatBytes } from '#shared/format'
import { ShareTextEditor } from './ShareTextEditor'
import styles from './ShareEditor.module.scss'

export type ShareDraftKind = 'text' | 'files'

interface Props {
  kind: ShareDraftKind
  editing: boolean
  text: string
  size: number
  selection?: DeviceShareSelection
  busy?: 'pick' | 'submit'
  onKindChange(kind: ShareDraftKind): void
  onTextChange(text: string): void
  onPick(kind: DeviceShareFileKind): void
  onClear(): void
}

export function ShareDraftContent({ kind, editing, text, size, selection, busy, onKindChange, onTextChange, onPick, onClear }: Props) {
  const { t } = useTranslation()
  const textMode = kind === 'text'
  const overLimit = size > deviceShareTextBytes
  const limits = formatBytes(size) + ' / ' + formatBytes(deviceShareTextBytes)
  const choose = textMode ? 'text_file' : 'files'
  const files = selection?.files ?? []

  return <section className={styles.draft}>
    {!editing && <Segmented<ShareDraftKind> block className={styles['content-choice']} value={kind} disabled={!!busy}
      onChange={onKindChange} aria-label={t('deviceSharing.contentType')} options={[
        { value: 'text', icon: <FileText size={17} aria-hidden="true" />, label: t('deviceSharing.text') },
        { value: 'files', icon: <Files size={17} aria-hidden="true" />, label: t('deviceSharing.files') },
      ]} />}
    {textMode && !selection && <ShareTextEditor text={text} disabled={!!busy} overLimit={overLimit} onChange={onTextChange} />}
    {selection && <div className={styles.selection}>
      <ul aria-label={t('deviceSharing.selectedFiles')}>
        {files.map((file, index) => <li key={index}>
          <FileText size={16} aria-hidden="true" /><span title={file.name}>{file.name}</span><small>{formatBytes(file.size)}</small>
        </li>)}
      </ul>
      <Button type="text" size="small" icon={<X size={16} />} aria-label={t('deviceSharing.clearSelection')} disabled={!!busy} onClick={onClear} />
    </div>}
    {selection?.text && <>
      <textarea className={styles.preview} readOnly rows={4} aria-label={t('deviceSharing.previewText')} value={selection.text.text} />
      <p className={styles.hint}>{t('deviceSharing.importPreviewHint')}</p>
    </>}
    <div className={styles.tools}>
      <Button type={textMode ? 'text' : 'default'} icon={textMode ? <FileInput size={16} /> : <FolderOpen size={16} />} loading={busy === 'pick'} disabled={busy === 'submit'}
        onClick={() => onPick(choose)}>
        {t(textMode ? 'deviceSharing.importText' : selection ? 'deviceSharing.replaceFiles' : 'deviceSharing.pickFiles')}
      </Button>
      {textMode && !selection && <span className={overLimit ? styles.error : styles.hint}>{limits}</span>}
      {!textMode && !selection && <span className={styles.hint}>{t('deviceSharing.pickFilesHint')}</span>}
    </div>
  </section>
}
