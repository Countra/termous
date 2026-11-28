import { useTranslation } from 'react-i18next'
import { CodingAgentCopyButton } from './CodingAgentCopyButton'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentOutputSection({ kind, text, wrap = false }: {
  kind: 'command' | 'result'; text: string; wrap?: boolean
}) {
  const { t } = useTranslation()
  const command = kind === 'command'
  return <div className={styles['output-section']}>
    <pre tabIndex={0} data-wrap={wrap}><code className={command ? styles.prompt : undefined}>{command && '$ '}{text}</code></pre>
    <CodingAgentCopyButton className={styles['copy-output']} text={text}
      label={t(command ? 'codingAgent.copyCommand' : 'codingAgent.copyResult')} />
  </div>
}
