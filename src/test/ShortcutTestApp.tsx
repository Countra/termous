import { App } from 'antd'
import type { ReactNode } from 'react'
import { ShortcutRuntimeProvider, ShortcutWindowAdapter } from '#app/shortcut-runtime'
import { defaultShortcutSettings, type ShortcutSettings } from '#entities/shortcuts'

export function ShortcutTestApp({ children, settings = defaultShortcutSettings }: {
  children: ReactNode
  settings?: ShortcutSettings
}) {
  return <ShortcutRuntimeProvider settings={settings}>
    <ShortcutWindowAdapter handlers={{}} />
    <App>{children}</App>
  </ShortcutRuntimeProvider>
}
