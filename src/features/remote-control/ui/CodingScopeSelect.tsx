import { useId, useState } from 'react'
import { Checkbox } from 'antd'
import { SelectControl } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import styles from './RemoteAccessPanels.module.scss'

export function CodingScopeSelect({ label, options, selected, disabled, copy, onChange }: {
  label: string; options: { value: string; label: string }[]; selected: string[]; disabled: boolean; copy: RemoteCopy
  onChange: (ids: string[]) => void
}) {
  const input = useId()
  const [search, setSearch] = useState('')
  const query = search.trim().toLocaleLowerCase()
  const matches = (text: string) => text.toLocaleLowerCase().includes(query)
  const matching = options.filter(option => matches(option.label)).map(option => option.value)
  const selectedIds = new Set(selected)
  const remaining = matching.filter(id => !selectedIds.has(id))
  const all = matching.length > 0 && !remaining.length
  const bulkLabel = query ? (all ? copy.clearHostResults : copy.selectHostResults) : (all ? copy.clearHosts : copy.selectHosts)
  function toggle() {
    if (all) {
      const visible = new Set(matching)
      onChange(selected.filter(id => !visible.has(id)))
    } else {
      onChange([...selected, ...remaining])
    }
  }
  return <div className={styles['scope-field']}>
    <div className={styles['scope-heading']}><label htmlFor={input}>{label}</label>
      <Checkbox aria-label={label + ' · ' + bulkLabel} checked={all} indeterminate={!all && remaining.length < matching.length}
        disabled={disabled || !matching.length} onChange={toggle}>{bulkLabel}</Checkbox>
    </div>
    <SelectControl id={input} mode="multiple" maxTagCount="responsive" value={selected} disabled={disabled} onChange={onChange}
      showSearch={{ searchValue: search, onSearch: setSearch, autoClearSearchValue: false, filterOption: (_query, option) => matches(String(option?.label ?? '')) }}
      options={options} />
  </div>
}
