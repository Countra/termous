import { App as AntdApp, Modal } from 'antd'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { ShortcutRuntimeProvider, ShortcutWindowAdapter } from '#app/shortcut-runtime'
import { createShortcutChord, defaultShortcutSettings, setShortcutBindingOverride, type ShortcutSettings } from '#entities/shortcuts'
import { contextActionMenuPopupClassName } from '#shared/ui'
import { AppShell } from './AppShell'
import { TopbarConnectionButton } from './TopbarConnectionButton'

const openAbout = vi.hoisted(() => vi.fn(async () => undefined))
const bridge = vi.hoisted(() => vi.fn<() => unknown>(() => null))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('#shared/bridge', () => ({
  getTermousBridge: bridge,
}))

vi.mock('#features/update', () => ({
  BrandVersionControl: () => null,
  useOpenUpdateWindow: () => ({ opening: false, open: openAbout }),
}))

test.each(['darwin', 'win32', 'linux'])('%s 侧栏切换后仍使用对应的窗口按钮', (platform) => {
  bridge.mockReturnValue({
    platform,
    windowControls: { isMaximized: async () => false, onMaximizeState: () => () => {} },
  })
  try {
    const shell = (collapsed: boolean) => (
      <AntdApp>
        <AppShell page="workbench" appVersion="1.3.1" sidebarCollapsed={collapsed} actionBusy={false}
          onNavigate={vi.fn()} onOpenConnectionLauncher={vi.fn()} onOpenLocalTerminal={vi.fn()}
          onOpenProductTour={vi.fn()} onToggleSidebar={vi.fn()}>
          <div />
        </AppShell>
      </AntdApp>
    )
    const { rerender } = render(shell(false))
    for (const collapsed of [false, true]) {
      if (collapsed) rerender(shell(true))
      const sidebar = screen.getByRole('complementary', { name: 'Primary' })
      expect(Boolean(sidebar.closest('[data-window-chrome="macos"]'))).toBe(platform === 'darwin')
      expect(Boolean(screen.queryByRole('button', { name: 'app.close' }))).toBe(platform !== 'darwin')
      expect(screen.getByRole('button', { name: collapsed ? 'app.expand' : 'app.collapse' })).toBeEnabled()
    }
  } finally {
    bridge.mockReset()
  }
})

test('远程桌面页主连接按钮与主机连接菜单共用主机入口', async () => {
  const user = userEvent.setup()
  const onOpenConnectionLauncher = vi.fn()
  render(
    <AntdApp>
      <AppShell
        page="remote-desktop"
        appVersion="1.0.0"
        sidebarCollapsed={false}
        actionBusy={false}
        onNavigate={vi.fn()}
        onOpenConnectionLauncher={onOpenConnectionLauncher}
        onOpenLocalTerminal={vi.fn()}
        onOpenProductTour={vi.fn()}
        onToggleSidebar={vi.fn()}
      >
        <div />
      </AppShell>
    </AntdApp>,
  )

  await user.click(screen.getByRole('button', { name: 'app.connect' }))
  expect(onOpenConnectionLauncher).toHaveBeenCalledTimes(1)

  const optionsButton = screen.getByRole('button', { name: 'app.connectionOptions' })
  await user.click(optionsButton)
  expect(optionsButton).toHaveAttribute('aria-expanded', 'true')
  await user.click(await screen.findByRole('menuitem', { name: 'workbench.hostLauncher.kicker' }))
  expect(onOpenConnectionLauncher).toHaveBeenCalledTimes(2)
  expect(optionsButton).toHaveAttribute('aria-expanded', 'false')
})

test('连接选项支持键盘选择、焦点返回和忙碌时收起', async () => {
  const user = userEvent.setup()
  const onOpenLauncher = vi.fn()
  const onOpenLocalTerminal = vi.fn()
  const renderButton = (disabled: boolean) => (
    <TopbarConnectionButton
      disabled={disabled}
      onOpenLauncher={onOpenLauncher}
      onOpenLocalTerminal={onOpenLocalTerminal}
    />
  )
  const { rerender } = render(renderButton(false))
  const optionsButton = screen.getByRole('button', { name: 'app.connectionOptions' })
  const connectButton = screen.getByRole('button', { name: 'app.connect' })

  optionsButton.focus()
  await user.keyboard('{ArrowDown}')
  expect(optionsButton).toHaveAttribute('aria-expanded', 'true')
  const menu = await screen.findByRole('menu')
  await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true))
  await user.keyboard('{Escape}')
  expect(optionsButton).toHaveAttribute('aria-expanded', 'false')
  await waitFor(() => expect(optionsButton).toHaveFocus())

  await user.keyboard('{Enter}')
  const firstItem = await screen.findByRole('menuitem', { name: 'workbench.hostLauncher.kicker' })
  await waitFor(() => expect(firstItem).toHaveFocus())
  expect(fireEvent.keyDown(firstItem, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 })).toBe(false)
  expect(onOpenLauncher).toHaveBeenCalledTimes(1)
  expect(optionsButton).toHaveAttribute('aria-expanded', 'false')
  expect(optionsButton).toHaveFocus()

  await user.click(optionsButton)
  await user.click(await screen.findByRole('menuitem', { name: 'workbench.openPowerShell' }))
  expect(onOpenLocalTerminal).toHaveBeenCalledExactlyOnceWith('powershell')
  expect(optionsButton).toHaveAttribute('aria-expanded', 'false')

  await user.click(optionsButton)
  expect(optionsButton).toHaveAttribute('aria-expanded', 'true')
  rerender(renderButton(true))
  expect(connectButton).toBeDisabled()
  expect(optionsButton).toBeDisabled()
  expect(optionsButton).toHaveAttribute('aria-expanded', 'false')
  await user.click(connectButton)
  expect(onOpenLauncher).toHaveBeenCalledTimes(1)
  rerender(renderButton(false))
  expect(optionsButton).toHaveAttribute('aria-expanded', 'false')
})

test('连接悬停提示跟随快捷键设置，在展开连接入口时收起', async () => {
  const user = userEvent.setup()
  const onOpenLauncher = vi.fn()
  const onOpenLocalTerminal = vi.fn()
  const tree = (settings: ShortcutSettings, launcherOpen = false) => (
    <ShortcutRuntimeProvider settings={settings}>
      <TopbarConnectionButton
        disabled={false}
        launcherOpen={launcherOpen}
        onOpenLauncher={onOpenLauncher}
        onOpenLocalTerminal={onOpenLocalTerminal}
      />
    </ShortcutRuntimeProvider>
  )
  const { rerender } = render(tree(defaultShortcutSettings))
  const connectButton = screen.getByRole('button', { name: 'app.connect' })
  await user.hover(connectButton)
  expect(await screen.findByRole('tooltip')).toHaveTextContent('app.connect · Ctrl+Shift+H')

  const actionId = 'app.host_launcher.open'
  const customSettings = {
    ...defaultShortcutSettings,
    overrides: setShortcutBindingOverride(defaultShortcutSettings, actionId, [createShortcutChord('KeyJ', 'j', ['alt'])]),
  }
  rerender(tree(customSettings))
  expect(connectButton).toHaveAttribute('aria-description', 'Alt+J')
  await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('app.connect · Alt+J'))

  const unboundSettings = { ...defaultShortcutSettings, overrides: setShortcutBindingOverride(customSettings, actionId, []) }
  rerender(tree(unboundSettings))
  expect(connectButton).not.toHaveAttribute('aria-description')
  await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(/^app\.connect$/))

  rerender(tree(unboundSettings, true))
  expect(connectButton).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument(), { timeout: 1800 })
})

test('在连接菜单内用全局快捷键打开弹窗后，关闭弹窗回到连接选项', async () => {
  const user = userEvent.setup()
  function Fixture() {
    const [launcherOpen, setLauncherOpen] = useState(false)
    const openLauncher = () => setLauncherOpen(true)
    return (
      <ShortcutRuntimeProvider settings={defaultShortcutSettings}>
        <ShortcutWindowAdapter handlers={{
          'app.host_launcher.open': () => {
            openLauncher()
            return 'handled'
          },
        }} />
        <TopbarConnectionButton disabled={false} launcherOpen={launcherOpen}
          onOpenLauncher={openLauncher} onOpenLocalTerminal={() => undefined} />
        <Modal open={launcherOpen} title="host-launcher" footer={null} transitionName=""
          onCancel={() => setLauncherOpen(false)} />
      </ShortcutRuntimeProvider>
    )
  }

  render(<Fixture />)
  const optionsButton = screen.getByRole('button', { name: 'app.connectionOptions' })
  await user.click(optionsButton)
  const menu = await screen.findByRole('menu')
  expect(optionsButton).toHaveAttribute('aria-controls', menu.id)
  const firstItem = within(menu).getByRole('menuitem', { name: 'workbench.hostLauncher.kicker' })
  await waitFor(() => expect(firstItem).toHaveFocus())

  fireEvent.keyDown(firstItem, { key: 'H', code: 'KeyH', ctrlKey: true, shiftKey: true })
  const dialog = await screen.findByRole('dialog', { name: 'host-launcher' })
  expect(optionsButton).toHaveAttribute('aria-expanded', 'false')
  expect(optionsButton).not.toHaveAttribute('aria-controls')
  await user.click(within(dialog).getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(optionsButton).toHaveFocus())
})

test('帮助菜单提供向导与关于窗口入口，并保留可访问名称', async () => {
  const user = userEvent.setup()
  const onOpenProductTour = vi.fn()
  render(
    <AntdApp>
      <AppShell
        page="workbench"
        appVersion="1.0.0"
        sidebarCollapsed={false}
        actionBusy={false}
        onNavigate={vi.fn()}
        onOpenConnectionLauncher={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onOpenProductTour={onOpenProductTour}
        onToggleSidebar={vi.fn()}
      >
        <div />
      </AppShell>
    </AntdApp>,
  )

  const helpButtons = screen.getAllByRole('button', { name: 'productTour.helpButton' })
  expect(helpButtons).toHaveLength(2)
  helpButtons.forEach((button) => {
    expect(button).toHaveAttribute('aria-haspopup', 'menu')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).not.toHaveAttribute('data-tour')
    expect(button.closest('[data-tour="product-tour-trigger"]')).not.toBeNull()
  })

  await user.click(helpButtons[0])
  expect(helpButtons[0]).toHaveAttribute('aria-expanded', 'true')
  expect(helpButtons[1]).toHaveAttribute('aria-expanded', 'false')
  const menuItem = await screen.findByRole('menuitem', { name: 'productTour.menuLabel' })
  const sidebarMenu = screen.getByRole('menu')
  await waitFor(() => expect(sidebarMenu.contains(document.activeElement)).toBe(true))
  expect(sidebarMenu).toHaveClass(contextActionMenuPopupClassName)
  expect(sidebarMenu.closest('.ant-dropdown')).toHaveClass(contextActionMenuPopupClassName)
  expect(within(sidebarMenu).getByRole('menuitem', { name: 'update.global.aboutMenuLabel' })).toBeEnabled()
  expect(document.querySelector('.ant-dropdown-placement-topLeft')).not.toBeNull()
  await user.click(menuItem)

  expect(onOpenProductTour).toHaveBeenCalledTimes(1)
  expect(helpButtons[0]).toHaveAttribute('aria-expanded', 'false')

  fireEvent.click(helpButtons[1])
  const topbarPopup = await waitFor(() => {
    const popup = document.querySelector<HTMLElement>('.ant-dropdown-placement-bottomLeft')
    expect(popup).not.toBeNull()
    return popup as HTMLElement
  })
  const topbarMenu = topbarPopup.querySelector<HTMLElement>('[role="menu"]')
  expect(topbarMenu).not.toBeNull()
  expect(topbarMenu).toHaveClass(contextActionMenuPopupClassName)
  expect(topbarPopup).toHaveClass(contextActionMenuPopupClassName)
  await user.click(within(topbarMenu!).getByRole('menuitem', { name: 'update.global.aboutMenuLabel' }))
  expect(openAbout).toHaveBeenCalledTimes(1)
  expect(onOpenProductTour).toHaveBeenCalledTimes(1)
  expect(helpButtons[1]).toHaveAttribute('aria-expanded', 'false')
})

test('折叠侧栏中的帮助按钮支持键盘开关菜单', async () => {
  const user = userEvent.setup()
  render(
    <AntdApp>
      <AppShell
        page="workbench"
        appVersion="1.0.0"
        sidebarCollapsed
        actionBusy={false}
        onNavigate={vi.fn()}
        onOpenConnectionLauncher={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onOpenProductTour={vi.fn()}
        onToggleSidebar={vi.fn()}
      >
        <div />
      </AppShell>
    </AntdApp>,
  )

  const [sidebarHelpButton] = screen.getAllByRole('button', {
    name: 'productTour.helpButton',
  })
  sidebarHelpButton.focus()
  await user.keyboard('{Enter}')

  expect(sidebarHelpButton).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(screen.getByRole('menu').contains(document.activeElement)).toBe(true))

  await user.keyboard('{Escape}')
  await waitFor(() => expect(sidebarHelpButton).toHaveAttribute('aria-expanded', 'false'))
  expect(document.activeElement).toBe(sidebarHelpButton)

  await user.keyboard(' ')
  expect(sidebarHelpButton).toHaveAttribute('aria-expanded', 'true')
})

test('窗口尺寸变化时关闭帮助菜单并同步可访问状态', async () => {
  const user = userEvent.setup()
  render(
    <AntdApp>
      <AppShell
        page="workbench"
        appVersion="1.0.0"
        sidebarCollapsed={false}
        actionBusy={false}
        onNavigate={vi.fn()}
        onOpenConnectionLauncher={vi.fn()}
        onOpenLocalTerminal={vi.fn()}
        onOpenProductTour={vi.fn()}
        onToggleSidebar={vi.fn()}
      >
        <div />
      </AppShell>
    </AntdApp>,
  )

  const helpButtons = screen.getAllByRole('button', { name: 'productTour.helpButton' })
  await user.click(helpButtons[0])
  await screen.findByRole('menuitem', { name: 'productTour.menuLabel' })

  fireEvent(window, new Event('resize'))

  await waitFor(() => {
    expect(helpButtons[0]).toHaveAttribute('aria-expanded', 'false')
    expect(helpButtons[1]).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector<HTMLElement>('.ant-dropdown')).toHaveStyle({
      pointerEvents: 'none',
    })
  })
})
