import type { BrowserWindowConstructorOptions } from 'electron'

// macOS 保留原生窗口按钮。位置以窗口左上角为原点，与对应顶栏的中线对齐。
export function windowChrome(platform: NodeJS.Platform, height: 48 | 56 = 48) {
  if (platform !== 'darwin') return { frame: false, titleBarStyle: 'default' } as const
  return {
    frame: true,
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 16, y: (height - 16) / 2 },
  } satisfies BrowserWindowConstructorOptions
}
