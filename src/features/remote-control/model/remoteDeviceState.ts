import type { RemoteDevice } from '#common/contracts'

// 设备列表和顶部快捷入口必须按同一份在线声明判断能否发起连接。
export function remoteDeviceState(device?: RemoteDevice) {
  if (!device) return 'unknown'
  if (device.trust !== 'active') return 'untrusted'
  if (device.online === 'offline') return 'offline'
  if (device.online !== 'online' || !device.advertisement?.protocol) return 'unknown'
  if (device.advertisement.protocol !== 'termous-remote-v1') return 'incompatible'
  if (device.advertisement.host_enabled === false) return 'disabled'
  return device.advertisement.host_enabled === true ? 'ready' : 'unknown'
}
