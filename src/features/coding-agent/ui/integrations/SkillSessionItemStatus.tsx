import {
  Archive, CircleAlert, CircleArrowUp, CircleCheck, CircleDashed, CircleHelp, CircleMinus, Copy,
  EyeOff, FilePenLine, FolderSymlink, type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { useCodingAgentSkillsStatus } from '../../model/useCodingAgentSkillsStatus'
import { CodingAgentToolbarTooltip } from '../primitives/CodingAgentToolbarTooltip'
import styles from './CodingAgentIntegrations.module.scss'

type SkillItem = ReturnType<typeof useCodingAgentSkillsStatus>['items'][number]

interface StatusIcon {
  icon: LucideIcon
  tone: 'positive' | 'accent' | 'attention' | 'muted'
}

const installationIcons = {
  missing: { icon: CircleDashed, tone: 'muted' },
  update: { icon: CircleArrowUp, tone: 'accent' },
  modified: { icon: FilePenLine, tone: 'attention' },
  conflict: { icon: Copy, tone: 'attention' },
  newer: { icon: CircleCheck, tone: 'muted' },
  retired: { icon: Archive, tone: 'muted' },
  retired_modified: { icon: FilePenLine, tone: 'attention' },
  retained: { icon: Archive, tone: 'muted' },
  unavailable: { icon: CircleAlert, tone: 'attention' },
} satisfies Record<Exclude<SkillItem['state'], 'current'>, StatusIcon>

const discoveryIcons = {
  discovered: { icon: CircleCheck, tone: 'positive' },
  disabled: { icon: CircleMinus, tone: 'muted' },
  unknown: { icon: CircleHelp, tone: 'muted' },
  otherSource: { icon: FolderSymlink, tone: 'accent' },
  undiscovered: { icon: EyeOff, tone: 'muted' },
} satisfies Record<SkillItem['discovery'], StatusIcon>

export function SkillSessionItemStatus({ state, discovery }: Pick<SkillItem, 'state' | 'discovery'>) {
  const { t } = useTranslation()
  const { icon: Icon, tone } = state === 'current' ? discoveryIcons[discovery] : installationIcons[state]
  const label = state === 'current' ? t(`codingAgent.integrations.discovery.${discovery}`) : t(`settings.mcp.skills.manage.state.${state}`)

  return <CodingAgentToolbarTooltip title={label}>
    <span className={styles['skill-status']} role="img" aria-label={label} tabIndex={0} data-tone={tone}>
      <Icon size={15} strokeWidth={1.7} aria-hidden="true" />
    </span>
  </CodingAgentToolbarTooltip>
}
