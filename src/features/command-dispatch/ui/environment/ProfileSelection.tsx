import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import type { Platform, Profile } from './catalog'

interface ProfileSelectionProps {
  profiles: Map<string, Profile>
  platforms: Platform[]
  value: string[]
  multiple: boolean
  disabled: boolean
  onChange: (ids: string[]) => void
}

export function ProfileSelection({ profiles, platforms, value, multiple, disabled, onChange }: ProfileSelectionProps) {
  const { t } = useTranslation()
  const label = t(multiple ? 'commandEnvironmentManager.addProfiles' : 'commandEnvironmentManager.profile')
  const options = useMemo(() => {
    const groups = new Map<string, { label: string; options: { label: string; value: string; disabled: boolean }[] }>()
    for (const profile of profiles.values()) {
      const group = groups.get(profile.hostId) ?? { label: profile.host, options: [] }
      const incompatible = !!profile.platform && !!platforms.length && !platforms.includes(profile.platform)
      group.options.push({
        label: [profile.label, incompatible && t('commandEnvironmentManager.mismatch')].filter(Boolean).join(' · '),
        value: profile.id,
        disabled: incompatible && !value.includes(profile.id),
      })
      groups.set(profile.hostId, group)
    }
    return [...groups.values()]
  }, [profiles, platforms, value, t])
  return <label>{label}
    <SelectControl<string | string[]> mode={multiple ? 'multiple' : undefined} showSearch={{ optionFilterProp: 'label' }}
      aria-label={label} placeholder={t('commandEnvironmentManager.chooseProfiles')} disabled={disabled}
      options={options} value={multiple ? value : value[0]} maxTagCount={3}
      onChange={next => onChange(Array.isArray(next) ? next : [next])} />
  </label>
}
