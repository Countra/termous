import { App, Button, Tooltip } from 'antd'
import { ArrowRight, Copy, Network, RadioTower, Target, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ForwardingConfig } from '@termous/remote-protocol/forwarding'
import { writeClipboardText } from '#shared/clipboard'
import { endpoint, forwardingMode } from '../model/forwarding'
import styles from './RemoteForwarding.module.scss'
import taskStyles from './RemoteForwardingTask.module.scss'

interface Props {
  config?: ForwardingConfig
  address?: string
  deviceName: string
  sshHost: string
  detailed?: boolean
}

interface RouteEndpoint {
  label: string
  location?: string
  value: string
}

export function RemoteForwardingRoute({ config, address, deviceName, sshHost, detailed = false }: Props) {
  const { t } = useTranslation()
  const mode = forwardingMode(config?.mode)
  const actual = mode === 'remote' ? undefined : address
  const dynamic = mode === 'dynamic'
  const listenLocation = mode === 'remote' ? sshHost || t('forwards.remoteWorkbench.remoteListen') : deviceName
  const targetLocation = mode === 'remote' ? deviceName : sshHost
  const listener: RouteEndpoint = {
    label: t(actual ? 'forwards.remoteWorkbench.listen' : 'forwards.remoteWorkbench.requestedBind'),
    location: detailed || mode === 'remote' ? listenLocation : undefined,
    value: actual || endpoint(config?.bindHost ?? '', config?.bindPort ?? 0),
  }
  const target: RouteEndpoint = {
    label: t(dynamic ? 'forwards.route.socksChannel' : 'forwards.remoteWorkbench.target'),
    location: detailed && !dynamic ? targetLocation : undefined,
    value: dynamic ? t('forwards.route.requestTarget') : endpoint(config?.targetHost ?? '', config?.targetPort ?? 0),
  }

  if (detailed) return <section className={taskStyles.section}>
    <h4>{t('forwards.remoteWorkbench.route')}</h4>
    <ol className={taskStyles['route-stops']}>
      <RouteStop {...listener} icon={RadioTower} />
      <RouteStop {...target} icon={dynamic ? Network : Target} isAddress={!dynamic} />
    </ol>
  </section>

  return <span className={styles.route}>
    <EndpointSummary {...listener} />
    <ArrowRight className={styles['route-arrow']} size={15} aria-hidden="true" />
    <EndpointSummary {...target} />
  </span>
}

function EndpointSummary({ label, location, value }: RouteEndpoint) {
  const caption = location ? `${label} · ${location}` : label
  return <span className={styles['endpoint-value']}>
    <span title={caption}>{caption}</span>
    <code title={value}>{value}</code>
  </span>
}

function RouteStop({ label, location, value, icon: Icon, isAddress = true }: RouteEndpoint & { icon: LucideIcon; isAddress?: boolean }) {
  return <li className={taskStyles['route-stop']}>
    <span className={taskStyles['route-marker']}><Icon size={17} aria-hidden="true" /></span>
    <div className={taskStyles['route-endpoint']}>
      <div className={taskStyles['route-label']}>
        <span>{label}</span>
        {location && <small>{location}</small>}
      </div>
      {isAddress ? <code>{value}</code> : <span>{value}</span>}
    </div>
    {isAddress && value !== '—' && <CopyAddress address={value} />}
  </li>
}

function CopyAddress({ address }: { address: string }) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const copyAddress = async () => {
    try {
      await writeClipboardText(address)
      void message.success(t('forwards.copyAddressDone', { address }))
    } catch {
      void message.error(t('forwards.copyAddressFailed'))
    }
  }
  const copyLabel = t('forwards.copyAddress', { address })

  return <Tooltip title={copyLabel}>
    <Button type="text" size="small" className={taskStyles['route-copy']} aria-label={copyLabel} icon={<Copy size={15} aria-hidden="true" />} onClick={() => void copyAddress()} />
  </Tooltip>
}
