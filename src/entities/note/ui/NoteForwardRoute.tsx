import { ArrowRight, Monitor, Network, Server } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNoteForwardEndpoint, type NoteForwardSpec } from '../model/forwardBlocks'
import styles from './NoteForwardRoute.module.scss'

type RouteSpec = Pick<NoteForwardSpec, 'mode' | 'bind_host' | 'bind_port' | 'target_host' | 'target_port'>

export function NoteForwardRoute({ spec, actual, preview = false, searchPositions }: {
  spec: RouteSpec; actual?: string; preview?: boolean; searchPositions?: boolean
}) {
  const { t } = useTranslation()
  const reverse = spec.mode === 'remote'
  const dynamic = spec.mode === 'dynamic'
  const listening = reverse ? undefined : actual
  const target = !dynamic && spec.target_host && spec.target_port
    ? formatNoteForwardEndpoint(spec.target_host, spec.target_port) : undefined
  const bindLabel = reverse ? 'sshRequestBind' : listening ? 'listener' : 'requestBind'
  const listenKey = preview && !reverse ? (dynamic ? 'socksListener' : 'deviceListener') : bindLabel
  const targetKey = preview ? (reverse ? 'deviceTarget' : 'sshTarget') : 'target'
  const ListenerIcon = reverse ? Server : dynamic ? Network : Monitor
  const TargetIcon = reverse ? Monitor : Server

  return <dl className={styles.route} data-preview={preview || undefined} data-single-endpoint={!target || undefined}>
    <div className={styles.endpoint}>
      <dt>{preview && <ListenerIcon size={14} aria-hidden="true" />}{t(`notes.forward.${listenKey}`)}</dt>
      <dd><code data-note-search-part={searchPositions || undefined}>{listening || formatNoteForwardEndpoint(spec.bind_host, spec.bind_port)}</code></dd>
    </div>
    {target && <div className={styles.endpoint}>
      {preview && <ArrowRight className={styles.arrow} size={15} aria-hidden="true" />}
      <dt>{preview && <TargetIcon size={14} aria-hidden="true" />}{t(`notes.forward.${targetKey}`)}</dt>
      <dd><code data-note-search-part={searchPositions || undefined}>{target}</code></dd>
    </div>}
  </dl>
}
