import { BookOpen, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { localFilePathStyle, type CodingAgentCatalogEntry } from '#common/coding-agent'
import { CodingAgentFileLink } from '../attachments/CodingAgentFileLink'
import styles from './CodingAgentComposer.module.scss'

export function CodingAgentDraftSkills({ ids, skills, remove }: {
  ids: string[]
  skills: CodingAgentCatalogEntry[]
  remove: (id: string) => void
}) {
  const { t } = useTranslation()
  if (!ids.length) return null
  return <div className={styles['draft-skills']}>
    {ids.map(id => {
      const skill = skills.find(item => item.id === id)
      const label = skill?.name ?? t('codingAgent.unavailableSkill')
      const content = <><BookOpen size={13} aria-hidden="true" /><span>{label}</span></>
      return <div className={styles['draft-skill']} key={id}>
        {skill?.path && localFilePathStyle(skill.path)
          ? <CodingAgentFileLink className={styles['draft-skill-label']} path={skill.path} title={skill.path}>{content}</CodingAgentFileLink>
          : <span className={styles['draft-skill-label']}>{content}</span>}
        <button className={styles['remove-skill']} type="button" aria-label={t('codingAgent.removeAttachment', { name: label })} onClick={() => remove(id)}>
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    })}
  </div>
}
