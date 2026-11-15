// 构建、产物检查和真实 Electron 验收共用沙箱入口清单，防止新增窗口遗漏检查。
export const sandboxPreloadEntries = Object.freeze([
  { entry: 'startup-preload', bridge: 'termousStartupBridge', probe: 'status', channel: 'startup:status' },
  { entry: 'update-preload', bridge: 'termousUpdate', probe: 'getState', channel: 'app-update:get-state' },
  { entry: 'desktop-automation-preload', bridge: 'termousDesktopAutomation', probe: 'bootstrap', channel: 'desktop-automation:bootstrap' },
  { entry: 'detached-preload', bridge: 'termousDetached', probe: 'bootstrap', channel: 'detached:bootstrap' },
  { entry: 'remote-preload', bridge: 'termousRemote', probe: 'bootstrap', channel: 'remote:bootstrap' },
  { entry: 'desktop-indicator-preload', bridge: 'termousDesktopIndicator', probe: 'state', channel: 'desktop-indicator:state' },
])
