import { useId } from 'react'
import { Button } from 'antd'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { codingAgentEnginePresentation } from '../engines/enginePresentation'
import styles from './CodingAgentSessionHome.module.scss'

export function CodingAgentSessionHome({ engine, creatingDisabled, onCreate }: {
  engine: string
  creatingDisabled: boolean
  onCreate: () => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const { Icon } = codingAgentEnginePresentation(engine)

  return <section className={styles.home} aria-labelledby={titleId}>
    <div className={styles.content}>
      <div className={styles.mark} aria-hidden="true"><Icon size={25} /></div>
      <h2 id={titleId}>{t('codingAgent.sessionHomeTitle')}</h2>
      <p>{t('codingAgent.sessionHomeDescription')}</p>
      <Button className={styles.action} type="primary" icon={<Plus size={16} aria-hidden="true" />} disabled={creatingDisabled} onClick={onCreate}>
        {t('codingAgent.newSession')}
      </Button>
    </div>
  </section>
}
