import { Alert, Button, Select, Spin, Tooltip } from 'antd'
import { AppWindow, RotateCw, ScanLine } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { hostDesktopTargetKey, type ElementSelector, type HostDesktopTarget } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { workflowError } from '../../../model/messages'
import { elementSourceOptions, useElementSources } from '../../../model/elements/useElementSources'
import { ElementPreviewSession } from './ElementPreviewSession'
import styles from './WorkflowElements.module.scss'

export function WorkflowElementPanel({ gateway, textOnly, onApply }: {
  gateway: WorkflowElementGateway; textOnly?: boolean; onApply?: (selector: ElementSelector) => Promise<void>
}) {
  const { t } = useTranslation()
  const { sources, loading, error, reload } = useElementSources(gateway, true)
  const [target, select] = useState<HostDesktopTarget>()
  const selected = target && hostDesktopTargetKey(target)
  const source = sources.find(candidate => hostDesktopTargetKey(candidate.target) === selected)

  return <section className={styles.panel} aria-label={t('desktopWorkflow.elements.title')}>
    <div className={styles.toolbar}>
      <AppWindow size={18} className={styles['source-icon']} aria-hidden />
      <Select showSearch allowClear optionFilterProp="label" className={styles.windows} aria-label={t('desktopWorkflow.elements.selectWindow')}
        placeholder={t('desktopWorkflow.elements.selectWindow')} value={source ? selected : undefined} loading={loading}
        options={elementSourceOptions(sources, t('desktopWorkflow.elements.untitledWindow'))}
        onChange={value => select(sources.find(item => hostDesktopTargetKey(item.target) === value)?.target)} />
      <Tooltip title={t('desktopWorkflow.elements.refreshWindows')}>
        <Button icon={<RotateCw size={15} />} aria-label={t('desktopWorkflow.elements.refreshWindows')} disabled={loading} onClick={reload} />
      </Tooltip>
    </div>
    {error && <Alert showIcon type="error" title={workflowError(error, t)} />}
    {source && target ? <ElementPreviewSession key={selected} gateway={gateway} target={target}
      textOnly={textOnly} onApply={onApply} /> : <div className={styles.empty}>
      <span className={styles['empty-icon']}>{loading ? <Spin size="small" /> : <ScanLine size={27} strokeWidth={1.45} />}</span>
      <strong>{t(loading ? 'desktopWorkflow.elements.loadingWindows' : sources.length ? 'desktopWorkflow.elements.chooseWindow' : 'desktopWorkflow.elements.noWindows')}</strong>
    </div>}
  </section>
}
