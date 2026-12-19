export type DesktopPermission = 'screen' | 'input'
export type DesktopPermissionAction = 'check' | 'recheck' | 'request_screen' | 'request_input'
export type DesktopPermissionStatus = 'allowed' | 'denied' | 'unavailable'
export interface DesktopPermissionResult {
  screen: DesktopPermissionStatus
  input: DesktopPermissionStatus | 'unchecked'
  captureDenied?: true
  error?: 'unsupported' | 'unavailable' | 'busy' | 'invalid' | 'timeout'
}

export interface DesktopPermissionsBridge {
  check(input: boolean): Promise<DesktopPermissionResult>
  recheck(): Promise<DesktopPermissionResult>
  request(permission: DesktopPermission): Promise<DesktopPermissionResult>
  openSettings(permission: DesktopPermission): Promise<boolean>
}

export const desktopPermissionChannels = {
  inspect: 'desktop-permissions:inspect',
  openSettings: 'desktop-permissions:settings',
} as const
