import { Button, Checkbox, Input, Radio } from 'antd'
import { Monitor, Search, Smartphone } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DeviceShareAudience, DeviceSharePeer } from '#common/contracts'
import { sharePeerOnline } from '../model/presentation'
import styles from './ShareAudienceFields.module.scss'

interface Props {
  value: DeviceShareAudience
  peers: DeviceSharePeer[]
  disabled: boolean
  onChange(value: DeviceShareAudience): void
}

export function ShareAudienceFields({ value, peers, disabled, onChange }: Props) {
  const { t } = useTranslation()
  const label = useId()
  const [query, setQuery] = useState('')
  const [onlineOnly, setOnlineOnly] = useState(false)
  const selected = new Set(value.device_ids ?? [])
  const search = query.trim().toLocaleLowerCase()
  const visible = peers.filter(peer =>
    (!onlineOnly || sharePeerOnline(peer)) && (peer.name || peer.id).toLocaleLowerCase().includes(search),
  )
  const selectedCount = peers.filter(peer => selected.has(peer.id)).length
  const visibleSelected = visible.filter(peer => selected.has(peer.id)).length

  function select(ids: string[], checked: boolean) {
    for (const id of ids) {
      if (checked) selected.add(id)
      else selected.delete(id)
    }
    onChange({ all: false, device_ids: [...selected] })
  }

  return (
    <fieldset className={styles.fieldset} disabled={disabled}>
      <legend id={label}>{t('deviceSharing.audience')}</legend>
      <Radio.Group className={styles.scope} value={value.all ? 'all' : 'devices'} aria-labelledby={label} disabled={disabled}
        onChange={event => onChange({ ...value, all: event.target.value === 'all' })}>
        <Radio value="all">{t('deviceSharing.allDevices')}</Radio>
        <Radio value="devices">{t('deviceSharing.selectedDevices')}</Radio>
      </Radio.Group>
      {!value.all && <div className={styles.directory}>
        <div className={styles.tools}>
          <Input size="small" allowClear prefix={<Search size={14} aria-hidden="true" />} value={query}
            disabled={disabled} aria-label={t('deviceSharing.searchDevices')} placeholder={t('deviceSharing.searchDevices')}
            onChange={event => setQuery(event.target.value)} />
          <Button size="small" aria-pressed={onlineOnly} disabled={disabled} onClick={() => setOnlineOnly(current => !current)}>
            {t('deviceSharing.onlineDevices')}
          </Button>
        </div>
        <div className={styles.selection}>
          <Checkbox checked={visible.length > 0 && visibleSelected === visible.length} indeterminate={visibleSelected > 0 && visibleSelected < visible.length}
            disabled={disabled || visible.length === 0} onChange={event => select(visible.map(peer => peer.id), event.target.checked)}>
            {t('deviceSharing.selectVisibleDevices')}
          </Checkbox>
          <span aria-live="polite">{t('deviceSharing.selectedDeviceCount', { count: selectedCount })}</span>
        </div>
        {visible.length ? <ul className={styles.devices}>
          {visible.map(peer => {
            const DeviceIcon = peer.platform === 'android' ? Smartphone : Monitor
            const online = sharePeerOnline(peer)
            const name = peer.name || peer.id
            return <li key={peer.id}>
              <Checkbox checked={selected.has(peer.id)} disabled={disabled}
                onChange={event => select([peer.id], event.target.checked)}>
                <span className={styles.device}>
                  <DeviceIcon size={16} aria-hidden="true" />
                  <span className={styles.name} title={name}>{name}</span>
                  <span className={styles.presence} data-online={online}>
                    {t(online ? 'deviceSharing.online' : peer.online === 'offline' ? 'deviceSharing.offline' : 'deviceSharing.presenceUnknown')}
                  </span>
                </span>
              </Checkbox>
            </li>
          })}
        </ul> : <p className={styles.empty}>{t(!peers.length ? 'deviceSharing.noDevices'
          : onlineOnly && !search ? 'deviceSharing.noOnlineDevices' : 'deviceSharing.noMatchingDevices')}</p>}
      </div>}
    </fieldset>
  )
}
