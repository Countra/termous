import { Tooltip } from 'antd'
import { CircleDashed, Network, Route, Waypoints } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { termousPopupProps } from '#shared/ui'
import { sharePathKind } from '../model/presentation'
import styles from './SharePathTag.module.scss'

const pathIcon = { direct: Route, relay: Network, mixed: Waypoints, pending: CircleDashed }

export function SharePathTag({ path, preference }: { path?: string; preference?: string }) {
  const { t } = useTranslation()
  const kind = sharePathKind(path)
  const Icon = pathIcon[kind]
  const label = t(`deviceSharing.path.${kind}`)
  const content = <><Icon size={12} aria-hidden="true" />{label}</>
  if (preference === undefined) return <span className={styles.tag} data-path={kind}>{content}</span>
  const details = t('deviceSharing.pathDetails', { path: label, preference })
  return <Tooltip {...termousPopupProps} title={details} trigger={['hover', 'focus']}>
    <button type="button" className={styles.tag} data-path={kind} aria-label={details}>{content}</button>
  </Tooltip>
}
