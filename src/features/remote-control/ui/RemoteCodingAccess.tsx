import { useState, type ReactNode } from 'react'
import { Button, Pagination, Popconfirm, Segmented, Tag } from 'antd'
import { ShieldCheck } from 'lucide-react'
import type { RemoteCodingRole, RemotePolicyChange, RemotePolicyEditor } from '#common/contracts'
import { termousPopconfirmProps } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import styles from './RemoteAccessPanels.module.scss'
import { CodingScopeSelect } from './CodingScopeSelect'

export function RemoteCodingAccess({ view, copy, disabled, change }: {
  view: RemotePolicyEditor; copy: RemoteCopy; disabled: boolean; change: (change: RemotePolicyChange) => void
}) {
  const [devices, setDevices] = useState<string[]>([])
  const [projects, setProjects] = useState<string[]>([])
  const [role, setRole] = useState<RemoteCodingRole>('view')
  const rules = view.policy.coding_rules ?? []
  const grants = view.policy.coding_grants ?? []
  const roster = view.coding_devices ?? []
  const catalog = view.coding_projects ?? []
  const labels = { view: copy.codingView, collaborate: copy.codingCollaborate, manage: copy.codingManage }
  const descriptions = { view: copy.codingViewHint, collaborate: copy.codingCollaborateHint, manage: copy.codingManageHint }
  const deviceName = (id: string) => roster.find(item => item.id === id)?.name || id
  const projectName = (id: string) => catalog.find(item => item.id === id)?.name || id
  const deviceIds = devices.filter(id => roster.some(d => d.id === id))
  const projectIds = projects.filter(id => catalog.some(p => p.id === id))
  const selection = { device_ids: deviceIds, project_ids: projectIds }
  const canApply = !disabled && deviceIds.length > 0 && projectIds.length > 0
  const isSelected = (entry: { device_id: string; project_id: string }) => deviceIds.includes(entry.device_id) && projectIds.includes(entry.project_id)
  const canRemove = canApply && (rules.some(isSelected) || grants.some(isSelected))
  const revoke = (action: RemotePolicyChange, blocked = disabled) =>
    <Popconfirm {...termousPopconfirmProps} title={copy.codingRevoke} disabled={blocked} onConfirm={() => change(action)}>
      <Button type="text" size="small" disabled={blocked}>{copy.codingRevoke}</Button>
    </Popconfirm>

  if (view.policy.access_mode === 'full') return <section className={styles.panel} aria-label={copy.coding}>
    <div className={styles['permission-row']}><span className={styles['resource-icon']}><ShieldCheck size={19} /></span>
      <div><h4>{copy.codingManage}</h4><p>{copy.codingFull}</p></div>
      <Tag>{copy.codingProjects} · {catalog.length}</Tag><Tag>{copy.codingDevices} · {roster.length}</Tag>
    </div>
    {!!roster.length && <><h4 className={styles.subheading}>{copy.codingTrustedDevices}</h4>
      <GrantList items={roster} row={device => <li key={device.id} className={styles['trusted-device']}>
        <span>{device.name || device.id}</span><small data-status={device.status ?? 'unknown'}>{copy[device.status ?? 'unknown']}</small>
      </li>} /></>}
  </section>
  return <section className={styles.panel} aria-label={copy.coding}>
    {view.coding_projects !== undefined && <>
      <div className={styles['coding-selection']}>
        <CodingScopeSelect label={copy.codingDevices} selected={deviceIds} onChange={setDevices} copy={copy} disabled={disabled}
          options={roster.map(d => ({ value: d.id, label: (d.name || d.id) + ' · ' + copy[d.status ?? 'unknown'] }))} />
        <CodingScopeSelect label={copy.codingProjects} selected={projectIds} onChange={setProjects} copy={copy} disabled={disabled}
          options={catalog.map(p => ({ value: p.id, label: p.name || p.id }))} />
      </div>
      <div className={styles['coding-role']}><Segmented aria-label={copy.codingRole} value={role} onChange={setRole} disabled={disabled}
        options={(['view', 'collaborate', 'manage'] as const).map(value => ({ value, label: labels[value] }))} />
        <p className={styles.hint}>{descriptions[role]}</p></div>
      <div className={styles['folder-actions']}>
        <Button type="primary" size="small" disabled={!canApply} onClick={() => change({ kind: 'coding_apply', coding_selection: { ...selection, role } })}>{copy.codingApply}</Button>
        {revoke({ kind: 'coding_remove', coding_selection: selection }, !canRemove)}
      </div>
    </>}
    {!!rules.length && <><h4 className={styles.subheading}>{copy.codingRules}</h4>
      <GrantList items={rules} row={rule => <li key={rule.id} className={styles['permission-row']}>
        <div><h4>{deviceName(rule.device_id)}</h4><p>{projectName(rule.project_id)}</p></div><Tag>{labels[rule.role]}</Tag>
        {revoke({ kind: 'coding_remove', coding_selection: { device_ids: [rule.device_id], project_ids: [rule.project_id] } })}
      </li>} /></>}
    {!!grants.length && <><h4 className={styles.subheading}>{copy.codingLegacy}</h4>
      <GrantList items={grants} row={grant => {
        const target = view.coding_targets?.find(d => d.directory_id === grant.directory_id && d.source_id === grant.source_id && d.engine_id === grant.engine_id && d.project_id === grant.project_id)
        const access = [grant.remote && copy.codingRemote, grant.inbox && copy.codingInbox, grant.execute && copy.codingExecute, grant.approve && copy.codingApprove, grant.auto_connect && copy.codingAutoConnect].filter(Boolean).join(' · ')
        return <li key={grant.id} className={styles['permission-row']}><div><h4>{deviceName(grant.device_id)} · {target?.name || projectName(grant.project_id)}</h4>
          <p>{grant.engine_id} · {target?.directory || grant.directory_id} · {access}</p></div>{revoke({ kind: 'coding_revoke', coding_grant: { id: grant.id } })}</li>
      }} /></>}
  </section>
}

function GrantList<T>({ items, row }: { items: T[]; row: (entry: T) => ReactNode }) {
  const [page, setPage] = useState(1)
  const pageSize = 20
  const current = Math.min(page, Math.ceil(items.length / pageSize))
  return <><ul className={styles['directory-list']}>{items.slice((current - 1) * pageSize, current * pageSize).map(row)}</ul>
    {items.length > pageSize && <Pagination size="small" current={current} pageSize={pageSize} total={items.length} onChange={setPage} showSizeChanger={false} />}
  </>
}
