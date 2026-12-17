import {
  Cable,
  Clock3,
  Cpu,
  HardDrive,
  Layers,
  Monitor,
  Network as NetworkIcon,
  RotateCcw,
  Server,
  TriangleAlert,
} from 'lucide-react'
import { Button, Flex, Skeleton, Tooltip, Typography } from 'antd'
import { useState, type ReactNode } from 'react'
import { DisclosureIcon, uiStyles, WorkspaceEmptyState as WorkbenchEmptyState } from '#shared/ui'
import { sessionInventoryDetails, supportsSessionTool, type NetworkInfo, type NetworkInterface, type Session } from '#entities/session'
import styles from './SystemInfoPanel.module.scss'

type InfoSession = Pick<Session, 'kind' | 'status' | 'inventory_status' | 'inventory_message' | 'linux_system_info' | 'windows_system_info' | 'system_info' | 'ssh_runtime'>

function formatWorkbenchTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

type WorkbenchTranslate = (key: string, options?: Record<string, string | number>) => string

interface SystemInfoTreeNode {
  key: string
  icon?: ReactNode
  label: string
  value: string
  children?: SystemInfoTreeNode[]
}

interface SystemInfoPanelProps {
  session: InfoSession | null
  t: WorkbenchTranslate
  requesting: boolean
  requestError: string
  onRetry: () => void
}

export function SystemInfoPanel({
  session,
  t,
  requesting,
  requestError,
  onRetry,
}: SystemInfoPanelProps) {
  const status = session?.inventory_status ?? 'idle'
  const linux = session?.linux_system_info
  const windows = session?.windows_system_info
  const common = session?.system_info ?? windows
  const runtimeUnknown = session?.ssh_runtime?.status === 'unknown'
  const [expandedKeys, setExpandedKeys] = useState(() => new Set<string>())
  if (!session || session.kind !== 'ssh' || session.status !== 'connected') {
    return (
      <WorkbenchEmptyState
        icon={<Monitor size={20} />}
        title={t('workbench.systemInfo.emptyTitle')}
        description={t('workbench.systemInfo.emptyHint')}
      />
    )
  }
  if ((status === 'collecting' || status === 'idle') && !requestError && !runtimeUnknown) {
    return (
      <div className={styles['system-info-loading']}>
        <div>
          <strong>{t('workbench.systemInfo.loadingTitle')}</strong>
          <span>{t('workbench.systemInfo.loadingHint')}</span>
        </div>
        <Skeleton active paragraph={{ rows: 5 }} title={false} />
      </div>
    )
  }
  if (status !== 'ready' || (!linux && !common)) {
    const failed = status === 'failed' || Boolean(requestError) || runtimeUnknown
    return (
      <WorkbenchEmptyState
        className={`system-info-message is-${status}`}
        tone={failed ? 'danger' : 'warning'}
        icon={<TriangleAlert size={18} />}
        title={status === 'unsupported' ? t('workbench.systemInfo.unsupportedTitle') : t('workbench.systemInfo.failedTitle')}
        description={requestError || (runtimeUnknown ? t('workbench.systemInfo.runtimeUnknown') : session.inventory_message) || t('workbench.systemInfo.failedHint')}
        action={failed ? (
          <Button
            size="small"
            className={`${uiStyles['secondary-button']} secondary-button`}
            loading={requesting}
            disabled={requesting}
            icon={<RotateCcw size={14} />}
            onClick={onRetry}
          >
            {requesting ? t('workbench.systemInfo.retrying') : t('workbench.systemInfo.retry')}
          </Button>
        ) : undefined}
      />
    )
  }
  const details = sessionInventoryDetails(session)
  const nodes = linux
    ? buildSystemInfoTree({ ...linux, ...common, cpu_cores: common?.logical_processors ?? linux.cpu_cores }, details, t)
    : common ? buildCommonInfoTree(common, windows, details, t) : []
  const osName = linux?.os_pretty_name || common?.os_name || linux?.os_name || t('workbench.systemInfo.unknownOS')
  const collectedAt = common?.collected_at || linux?.collected_at
  const platform = session.ssh_runtime?.platform || (windows ? 'windows' : linux ? 'linux' : '')
  const toggleNode = (key: string) => {
    setExpandedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }
  return (
    <div className={styles['system-info-panel']}>
      <div className={styles['system-info-summary']}>
        <Flex align="center" justify="space-between">
          <span className={styles['system-info-platform']}>
            <Server size={14} />
            {platform === 'windows' || platform === 'linux' ? t(`hosts.platform.${platform}`) : platform || t('fields.none')}
          </span>
          {supportsSessionTool(session.ssh_runtime, 'inventory') && (
            <Tooltip title={t('workbench.systemInfo.refresh')}>
              <Button
                type="text"
                size="small"
                aria-label={t('workbench.systemInfo.refresh')}
                loading={requesting}
                disabled={requesting}
                icon={<RotateCcw size={15} />}
                onClick={onRetry}
              />
            </Tooltip>
          )}
        </Flex>
        <Tooltip title={osName}>
          <strong>{osName}</strong>
        </Tooltip>
        <span>{collectedAt ? t('workbench.systemInfo.collectedAt', { time: formatWorkbenchTime(collectedAt) }) : t('fields.none')}</span>
      </div>
      {requestError && <Typography.Text type="danger" role="alert">{requestError}</Typography.Text>}
      <div className={styles['system-info-tree']} role="tree">
        {nodes.map((node) => (
          <SystemInfoTreeRow key={node.key} node={node} expandedKeys={expandedKeys} level={0} onToggle={toggleNode} />
        ))}
      </div>
    </div>
  )
}

function SystemInfoTreeRow({
  node,
  expandedKeys,
  level,
  onToggle,
}: {
  node: SystemInfoTreeNode
  expandedKeys: Set<string>
  level: number
  onToggle: (key: string) => void
}) {
  const hasChildren = Boolean(node.children?.length)
  const expanded = hasChildren && expandedKeys.has(node.key)
  return (
    <div
      className={[
        styles['system-info-tree-node'],
        styles[`level-${level}`],
      ].filter(Boolean).join(' ')}
      role="treeitem"
      aria-expanded={hasChildren ? expanded : undefined}
    >
      <button
        type="button"
        className={[
          styles['system-info-tree-row'],
          hasChildren ? styles['is-expandable'] : '',
        ].filter(Boolean).join(' ')}
        onClick={() => hasChildren && onToggle(node.key)}
      >
        <span className={styles['system-info-tree-label']}>
          <span className={styles['system-info-tree-toggle']} aria-hidden="true">
            {hasChildren ? <DisclosureIcon expanded={expanded} /> : null}
          </span>
          {node.icon ? <span className={styles['system-info-tree-icon']}>{node.icon}</span> : null}
          <span title={node.label}>{node.label}</span>
        </span>
        <Tooltip title={node.value}>
          <span className={styles['system-info-tree-value']}>{node.value}</span>
        </Tooltip>
      </button>
      {expanded && node.children?.length ? (
        <div className={styles['system-info-tree-children']} role="group">
          {node.children.map((child) => (
            <SystemInfoTreeRow key={child.key} node={child} expandedKeys={expandedKeys} level={level + 1} onToggle={onToggle} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function buildSystemInfoTree(
  info: NonNullable<Session['linux_system_info']>,
  details: ReturnType<typeof sessionInventoryDetails>,
  t: WorkbenchTranslate,
): SystemInfoTreeNode[] {
  return [
    { key: 'hostname', icon: <Monitor size={15} />, label: t('workbench.systemInfo.hostname'), value: valueOrNone(info.hostname, t) },
    { key: 'kernel', icon: <Layers size={15} />, label: t('workbench.systemInfo.kernel'), value: valueOrNone(info.kernel, t) },
    {
      key: 'cpu',
      icon: <Cpu size={15} />,
      label: t('workbench.systemInfo.cpu'),
      value: valueOrNone(details.cpuModel, t),
      children: [
        { key: 'cpu-cores', label: t('workbench.systemInfo.cpuCores'), value: formatCPUCoreCount(info.cpu_cores, t) },
        { key: 'cpu-frequency', label: t('workbench.systemInfo.cpuFrequency'), value: formatCPUFrequency(info.cpu_frequency_mhz, t) },
      ],
    },
    { key: 'memory', icon: <HardDrive size={15} />, label: t('workbench.systemInfo.memory'), value: formatMemory(info.memory_total_bytes, t) },
    buildSystemNetworkNode(details.network, t),
    { key: 'architecture', icon: <Cable size={15} />, label: t('workbench.systemInfo.architecture'), value: valueOrNone(info.architecture, t) },
    { key: 'uptime', icon: <Clock3 size={15} />, label: t('workbench.systemInfo.uptime'), value: formatUptime(info.uptime_seconds, t) },
  ]
}

function buildCommonInfoTree(
  info: NonNullable<Session['system_info']>,
  windows: Session['windows_system_info'],
  details: ReturnType<typeof sessionInventoryDetails>,
  t: WorkbenchTranslate,
): SystemInfoTreeNode[] {
  const processors = {
    key: 'cpu-cores',
    label: t('workbench.systemInfo.logicalProcessors'),
    value: info.logical_processors > 0 ? String(info.logical_processors) : t('fields.none'),
  }
  return [
    { key: 'hostname', icon: <Monitor size={15} />, label: t('workbench.systemInfo.hostname'), value: valueOrNone(info.hostname, t) },
    { key: 'version', icon: <Layers size={15} />, label: t('workbench.systemInfo.osVersion'), value: valueOrNone([info.os_version, windows?.build].filter(Boolean).join(' · '), t) },
    details.cpuModel
      ? { key: 'cpu', icon: <Cpu size={15} />, label: t('workbench.systemInfo.cpu'), value: details.cpuModel, children: [processors] }
      : { ...processors, icon: <Cpu size={15} /> },
    { key: 'memory', icon: <HardDrive size={15} />, label: t('workbench.systemInfo.memory'), value: formatMemory(info.memory_total_bytes, t) },
    ...(details.network ? [buildSystemNetworkNode(details.network, t)] : []),
    { key: 'architecture', icon: <Cable size={15} />, label: t('workbench.systemInfo.architecture'), value: valueOrNone(info.architecture, t) },
    ...(windows ? [{
      key: 'booted', icon: <Clock3 size={15} />, label: t('workbench.systemInfo.bootedAt'),
      value: windows.booted_at ? formatWorkbenchTime(windows.booted_at) : t('fields.none'),
    }] : []),
  ]
}

function buildSystemNetworkNode(network: NetworkInfo | null | undefined, t: WorkbenchTranslate): SystemInfoTreeNode {
  const interfaces = (Array.isArray(network?.interfaces) ? network.interfaces : []).filter(Boolean)
  const addressCount = interfaces.reduce(
    (total, networkInterface) => total + (Array.isArray(networkInterface?.addresses) ? networkInterface.addresses.length : 0),
    0,
  )
  let value = t('workbench.systemInfo.networkUnavailable')
  if (network?.status === 'failed') {
    value = t('workbench.systemInfo.networkFailed')
  } else if (network?.status === 'partial' && interfaces.length) {
    value = t('workbench.systemInfo.networkSummaryPartial', { interfaces: interfaces.length, addresses: addressCount })
  } else if (network?.status === 'ready') {
    value = interfaces.length
      ? t('workbench.systemInfo.networkSummary', { interfaces: interfaces.length, addresses: addressCount })
      : t('workbench.systemInfo.networkNoInterfaces')
  }
  return {
    key: 'network',
    icon: <NetworkIcon size={15} />,
    label: t('workbench.systemInfo.network'),
    value,
    children: interfaces.map((networkInterface, interfacePosition) => {
      const addresses = (Array.isArray(networkInterface?.addresses) ? networkInterface.addresses : []).filter(Boolean)
      const rawInterfaceName = networkInterface?.name?.trim() || ''
      const interfaceName = rawInterfaceName || t('workbench.systemInfo.unnamedInterface', { index: interfacePosition + 1 })
      const interfaceKey = `${networkInterface.index ?? 0}-${rawInterfaceName || `unnamed-${interfacePosition}`}`
      return {
        key: `network-interface-${interfaceKey}`,
        label: interfaceName,
        value: addresses.length
          ? t('workbench.systemInfo.interfaceAddressCount', { count: addresses.length })
          : network?.status === 'partial' ? t('fields.none') : t('workbench.systemInfo.noAssignedAddress'),
        children: [
          ...addresses.map((address, addressPosition) => ({
            key: `network-address-${interfaceKey}-${address.family}-${address.address}-${address.prefix_length}-${addressPosition}`,
            label: address.family === 'ipv6' ? t('workbench.systemInfo.ipv6') : t('workbench.systemInfo.ipv4'),
            value: formatNetworkAddress(address.address, address.prefix_length, t),
          })),
          ...networkMetadata(networkInterface, t),
        ],
      }
    }),
  }
}

function networkMetadata(item: NetworkInterface, t: WorkbenchTranslate): SystemInfoTreeNode[] {
  const rows: SystemInfoTreeNode[] = []
  if (item.oper_state) {
    const state = item.oper_state === 'up' ? t('workbench.systemInfo.networkUp') :
      item.oper_state === 'down' ? t('workbench.systemInfo.networkDown') : t('workbench.systemInfo.networkUnknown')
    rows.push({ key: 'state', label: t('workbench.systemInfo.networkState'), value: state })
  }
  if (item.mac_address) rows.push({ key: 'mac', label: t('workbench.systemInfo.macAddress'), value: item.mac_address })
  if (item.mtu) rows.push({ key: 'mtu', label: t('workbench.systemInfo.mtu'), value: String(item.mtu) })
  return rows
}

function formatNetworkAddress(address: string, prefixLength: number, t: WorkbenchTranslate): string {
  const normalizedAddress = address?.trim()
  if (!normalizedAddress) {
    return t('fields.none')
  }
  return Number.isInteger(prefixLength) && prefixLength >= 0 ? `${normalizedAddress}/${prefixLength}` : normalizedAddress
}

function valueOrNone(value: string | undefined, t: WorkbenchTranslate) {
  return value && value.trim() ? value : t('fields.none')
}

function formatCPUCoreCount(value: number | undefined, t: WorkbenchTranslate) {
  if (!value || value <= 0) {
    return t('fields.none')
  }
  return t('workbench.systemInfo.cpuCoreCount', { count: value })
}

function formatCPUFrequency(value: number | undefined, t: WorkbenchTranslate) {
  if (!value || value <= 0) {
    return t('fields.none')
  }
  if (value >= 1000) {
    return `${Number((value / 1000).toFixed(2))} GHz`
  }
  return `${value.toFixed(0)} MHz`
}

function formatMemory(value: number | undefined, t: WorkbenchTranslate) {
  if (!value || value <= 0) {
    return t('fields.none')
  }
  const gib = value / 1024 / 1024 / 1024
  if (gib >= 1) {
    return `${gib.toFixed(gib >= 10 ? 0 : 1)} GB`
  }
  return `${(value / 1024 / 1024).toFixed(0)} MB`
}

function formatUptime(value: number | undefined, t: WorkbenchTranslate) {
  if (!value || value <= 0) {
    return t('fields.none')
  }
  const days = Math.floor(value / 86400)
  const hours = Math.floor((value % 86400) / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  if (days > 0) {
    return t('workbench.systemInfo.uptimeDays', { days, hours })
  }
  if (hours > 0) {
    return t('workbench.systemInfo.uptimeHours', { hours, minutes })
  }
  return t('workbench.systemInfo.uptimeMinutes', { minutes: Math.max(minutes, 1) })
}
