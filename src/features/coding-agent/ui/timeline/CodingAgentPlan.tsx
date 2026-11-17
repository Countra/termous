import { useState } from 'react'
import type { ReactNode } from 'react'
import { App, Button, Modal } from 'antd'
import { Copy, Lightbulb, Maximize2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { writeClipboardText } from '#shared/clipboard'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentPlan({ text, children }: { text: string; children: ReactNode }) {
  const { t } = useTranslation(), { message } = App.useApp(), [expanded, setExpanded] = useState(false)
  return <>
    <div className={styles['plan-heading']}>
      <Lightbulb size={15} /><span>Plan</span>
      <Button type="text" size="small" aria-label={t('codingAgent.copy')} icon={<Copy size={14} />} onClick={() => { void writeClipboardText(text).then(() => message.success(t('codingAgent.copied'))).catch((error: Error) => message.error(error.message)) }} />
      <Button type="text" size="small" aria-label={t('codingAgent.expandPlan')} icon={<Maximize2 size={14} />} onClick={() => setExpanded(true)} />
    </div>
    <div className={styles['plan-body']} tabIndex={0} role="region" aria-label="Plan">{children}</div>
    {expanded && <Modal open title="Plan" width={920} rootClassName={modalSurfaceStyles.root} footer={null} onCancel={() => setExpanded(false)}><div className={styles['expanded-plan']} tabIndex={0}>{children}</div></Modal>}
  </>
}
