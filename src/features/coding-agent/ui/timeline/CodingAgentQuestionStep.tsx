import { MessageCircleQuestion } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import styles from './CodingAgentActivity.module.scss'

function questionStatus(status?: string) {
  switch (status) {
    case 'answered': case 'skipped': case 'unanswered': case 'submitted': case 'uncertain': return status
    default: return 'pending'
  }
}

export function CodingAgentQuestionStep({ item, expanded, onExpand }: {
  item: CodingAgentItem; expanded?: boolean; onExpand: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const status = questionStatus(item.status)
  const answered = item.questions?.filter(question => question.state === 'answered' || question.state === 'hidden').length ?? 0
  const label = status === 'answered' && !item.truncated && item.questions?.length
    ? t('codingAgent.questionStep.answeredCount', { answered, total: item.questions.length })
    : t(`codingAgent.questionStep.${status}`)
  return <CodingAgentDisclosure anchor={JSON.stringify([item.turn_id, item.id])} expanded={expanded} onExpand={onExpand}
    detailClass={styles['question-detail']} label={<>
      <MessageCircleQuestion size={14} aria-hidden="true" />
      <span className={styles.summary}>{t('codingAgent.questionStep.label')}</span>
      <span className={styles['question-status']}>{label}</span>
    </>}>
    <ol>
      {item.questions?.map((question, index) => <li key={index}>
        <p>{question.text}</p>
        {question.answers?.length ? question.answers.map((answer, answerIndex) => <p key={answerIndex}>{answer}</p>)
          : <small>{t(`codingAgent.questionStep.${question.state === 'hidden' ? 'hidden' : questionStatus(question.state)}`)}</small>}
      </li>)}
    </ol>
    {item.truncated && <small>{t('codingAgent.questionStep.truncated')}</small>}
  </CodingAgentDisclosure>
}
