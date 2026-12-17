import type { UpdatePreferences } from '#common/contracts'

export type UpdatePreferenceKey = 'automatic_check' | 'check_interval' | 'automatic_download' | 'release_channel'
export type PendingPreferenceValues = Partial<Pick<UpdatePreferences, UpdatePreferenceKey>>

export function isPreferencePending(
  values: PendingPreferenceValues,
  key: UpdatePreferenceKey,
) {
  return Object.prototype.hasOwnProperty.call(values, key)
}
