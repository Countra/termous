import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Modal } from 'antd'
import { Lightbulb, Maximize2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodingAgentCopyButton } from './CodingAgentCopyButton'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentPlan({ text, children }: { text: string; children: ReactNode }) {
  const { t } = useTranslation(), [expanded, setExpanded] = useState(false)
  return <>
    <div className={styles['plan-heading']}>
      <Lightbulb size={15} /><span>Plan</span>
      <CodingAgentCopyButton text={text} label={t('codingAgent.copy')} />
      <Button type="text" size="small" aria-label={t('codingAgent.expandPlan')} icon={<Maximize2 size={14} />} onClick={() => setExpanded(true)} />
    </div>
    <div className={styles['plan-body']} tabIndex={0} role="region" aria-label="Plan">{children}</div>
    {expanded && <Modal open title="Plan" width={920} rootClassName={modalSurfaceStyles.root} footer={null} onCancel={() => setExpanded(false)}><div className={styles['expanded-plan']} tabIndex={0}>{children}</div></Modal>}
  </>
}
