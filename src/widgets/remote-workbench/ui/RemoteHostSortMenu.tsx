import { Button, Tooltip } from 'antd'
import { ArrowUp, Check, ListFilter } from 'lucide-react'
import type { RemoteCopy } from '#features/remote-control'
import { ActionDropdown } from '#shared/ui'
import { parseHostSort, type HostSort } from '../model/resources'
import styles from './RemoteResources.module.scss'

interface Props {
  copy: RemoteCopy
  sort: HostSort
  onChange(sort: HostSort): void
}

export function RemoteHostSortMenu({ copy, sort, onChange }: Props) {
  const fields = { default: copy.sortDefault, name: copy.sortName, recent: copy.sortRecent }
  const title = `${copy.hostSort} · ${fields[sort.by]}`
  const descending = sort.direction === 'desc'
  const toggle = descending ? copy.sortAscending : copy.sortDescending

  return <div className={styles['host-sort']} data-sorted={sort.by !== 'default' || descending}>
    <ActionDropdown placement="bottomRight" menu={{
      selectable: true, selectedKeys: [sort.by],
      items: Object.entries(fields).map(([key, label]) => ({
        key, label, icon: <Check size={14} aria-hidden="true" opacity={sort.by === key ? 1 : 0} />,
      })),
      onClick: ({ key }) => { if (key !== sort.by) onChange(parseHostSort(key)) },
    }}>
      <Button type="text" title={title} aria-label={title} aria-haspopup="menu" icon={<ListFilter size={16} />} />
    </ActionDropdown>
    <Tooltip title={toggle} trigger={['hover', 'focus']}>
      <Button type="text" aria-label={toggle} data-direction={sort.direction} icon={<ArrowUp size={15} />}
        onClick={() => onChange({ ...sort, direction: descending ? 'asc' : 'desc' })} />
    </Tooltip>
  </div>
}
