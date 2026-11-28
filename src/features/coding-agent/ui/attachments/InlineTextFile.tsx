import { useState } from 'react'
import { Modal } from 'antd'
import { FileText } from 'lucide-react'
import { modalSurfaceStyles } from '#shared/ui'
import type { InlineTextAttachment } from '../../model/userMessage'
import styles from './CodingAgentAttachment.module.scss'

export function InlineTextFile({file}: {file: InlineTextAttachment}) {
  const [open,setOpen] = useState(false)
  return <><button type="button" className={styles.file} onClick={()=>setOpen(true)}><FileText size={16}/><span>{file.name}</span></button>
    {open && <Modal open width={760} footer={null} title={file.name} rootClassName={modalSurfaceStyles.root} onCancel={()=>setOpen(false)}>
      <pre className={styles['text-preview']}>{file.text}</pre>
    </Modal>}</>
}
