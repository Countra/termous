import type { ReactNode } from 'react'
import { App, Button, Collapse, ConfigProvider, Drawer, Dropdown, Modal, Popconfirm, Popover, Select, Tooltip } from 'antd'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { termousNotificationClassNames, termousPopconfirmProps, termousPopupProps } from '#shared/ui'
import { TermousUiProvider } from './TermousUiProvider'
import styles from './TermousUiProvider.module.scss'

function WithoutMotion({ children }: { children: ReactNode }) {
  return <ConfigProvider theme={{ token: { motion: false } }}>{children}</ConfigProvider>
}

async function findVisiblePopup() {
  const popup = await screen.findByRole('tooltip')
  // 关闭动效后仍有异步入场准备阶段，role 查询不会排除透明节点。
  await waitFor(() => expect(popup).toBeVisible())
  return popup
}

function NotificationActions({ onOpen }: { onOpen: () => void }) {
  const { notification } = App.useApp()
  return <>
    <Button onClick={() => notification.info({ key: 'activity', title: '编程工作台有新进展', duration: 0, role: 'status',
      actions: <Button onClick={() => { onOpen(); notification.destroy('activity') }}>查看工作台</Button>,
    })}>显示工作台提示</Button>
    <Button onClick={() => notification.warning({ title: '连接中断', description: '请检查网络后重试。',
      duration: 0, className: 'feature-notice', classNames: { description: 'feature-detail' },
    })}>显示连接提示</Button>
  </>
}

test('应用通知默认继承共享样式，独立操作与带详情的通知均可正常交互', async () => {
  const user = userEvent.setup()
  const onOpen = vi.fn()
  const classes = termousNotificationClassNames
  render(<TermousUiProvider theme="dark" language="zh-CN"><NotificationActions onOpen={onOpen} /></TermousUiProvider>, { wrapper: WithoutMotion })

  await user.click(screen.getByRole('button', { name: '显示工作台提示' }))
  const activity = await screen.findByRole('status')
  expect(activity).toHaveClass(classes.root)
  expect(activity.closest('.ant-notification-topRight')).toHaveClass(classes.list)
  expect(within(activity).getByText('编程工作台有新进展')).toHaveClass(classes.title)
  const open = within(activity).getByRole('button', { name: '查看工作台' })
  expect(open.parentElement).toHaveClass(classes.actions)
  await user.click(open)
  expect(onOpen).toHaveBeenCalledOnce()
  await waitFor(() => expect(activity).not.toBeInTheDocument())

  await user.click(screen.getByRole('button', { name: '显示连接提示' }))
  const warning = await screen.findByRole('alert')
  expect(warning).toHaveClass(classes.root, 'feature-notice')
  expect(warning.closest('.ant-notification-topRight')).toHaveClass(classes.list)
  expect(within(warning).getByText('请检查网络后重试。')).toHaveClass(classes.description, 'feature-detail')
  await user.click(within(warning).getByRole('button', { name: '关闭' }))
  await waitFor(() => expect(warning).not.toBeInTheDocument())
})

test('折叠组件继承公共图标并跟随键盘展开，业务显式图标仍可覆盖', async () => {
  const user = userEvent.setup()
  render(<TermousUiProvider theme="dark" language="zh-CN">
    <ConfigProvider wave={{ disabled: true }}>
      <Collapse items={[{ key: 'advanced', label: '高级选项', children: '高级内容' }]} />
      <Collapse expandIcon={() => <span aria-hidden="true">业务图标</span>} items={[{ key: 'custom', label: '自定义选项', children: '自定义内容' }]} />
    </ConfigProvider>
  </TermousUiProvider>, { wrapper: WithoutMotion })
  const trigger = screen.getByRole('button', { name: '高级选项' })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger.querySelector('svg')).toHaveAttribute('data-expanded', 'false')
  trigger.focus()
  await user.keyboard('{Enter}')
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(trigger.querySelector('svg')).toHaveAttribute('data-expanded', 'true')
  expect(screen.getByText('高级内容')).toBeVisible()
  expect(screen.getByText('业务图标')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '自定义选项' }).querySelector('svg')).toBeNull()
})

test.each(['dark', 'light'] as const)('%s 主题下二次确认自动使用公共 Portal 样式，并保留调用方样式和取消行为', async (theme) => {
  const user = userEvent.setup()
  const confirm = vi.fn()
  render(<TermousUiProvider theme={theme} language="zh-CN">
    <Popconfirm title="删除转发配置？" description="只删除保存的配置。" onConfirm={confirm}
      rootClassName="feature-confirm" classNames={{ container: 'feature-container' }}
      okText="删除" cancelText="取消" okButtonProps={{ danger: true }}>
      <Button>删除配置</Button>
    </Popconfirm>
  </TermousUiProvider>, { wrapper: WithoutMotion })
  await user.click(screen.getByRole('button', { name: '删除配置' }))
  const popup = await findVisiblePopup()
  expect(popup.closest('.ant-popover')).toHaveClass(termousPopconfirmProps.classNames.root, 'feature-confirm')
  expect(popup).toHaveClass(termousPopconfirmProps.classNames.container, 'feature-container')
  expect(popup.closest('.ant-popover')).toHaveClass(termousPopupProps.classNames.root)
  expect(popup).toHaveClass(termousPopupProps.classNames.container)
  expect(within(popup).getByRole('button', { name: '删除' })).toHaveClass('ant-btn-dangerous')
  expect(confirm).not.toHaveBeenCalled()
  await user.click(within(popup).getByRole('button', { name: '取消' }))
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())
  expect(confirm).not.toHaveBeenCalled()
})

test('显式公共样式与全局配置兼容，异步确认完成前保持等待状态', async () => {
  const user = userEvent.setup()
  let finish!: () => void
  const confirm = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
  render(<TermousUiProvider theme="dark" language="zh-CN">
    <Popconfirm {...termousPopconfirmProps} title="终止进程？" onConfirm={confirm} okText="终止" cancelText="取消">
      <Button>进程操作</Button>
    </Popconfirm>
  </TermousUiProvider>, { wrapper: WithoutMotion })
  await user.click(screen.getByRole('button', { name: '进程操作' }))
  const popup = await findVisiblePopup()
  const button = within(popup).getByRole('button', { name: '终止' })
  await user.click(button)
  expect(confirm).toHaveBeenCalledTimes(1)
  await waitFor(() => {
    expect(button).toHaveClass('ant-btn-loading')
    expect(popup).toBeVisible()
  })
  await act(async () => finish())
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())
})

test('普通浮层继承公共阴影样式，保留业务样式且不混入二次确认外观', async () => {
  const user = userEvent.setup()
  render(<TermousUiProvider theme="dark" language="zh-CN">
    <Popover trigger="click" content="普通内容" classNames={{ root: 'feature-popover', container: 'feature-surface' }}>
      <Button>展开</Button>
    </Popover>
  </TermousUiProvider>, { wrapper: WithoutMotion })
  await user.click(screen.getByRole('button', { name: '展开' }))
  const popup = await findVisiblePopup()
  expect(popup.closest('.ant-popover')).toHaveClass(termousPopupProps.classNames.root, 'feature-popover')
  expect(popup).toHaveClass(termousPopupProps.classNames.container, 'feature-surface')
  expect(popup.closest('.ant-popover')).not.toHaveClass(termousPopconfirmProps.classNames.root)
  expect(popup).not.toHaveClass(termousPopconfirmProps.classNames.container)
})

test('菜单、子菜单和选择器的 Portal 继承公共动效样式', async () => {
  const user = userEvent.setup()
  render(<TermousUiProvider theme="dark" language="zh-CN">
    <Dropdown trigger={['click']} classNames={{ root: 'feature-menu' }} menu={{
      items: [{ key: 'nested', label: '更多选项', children: [{ key: 'leaf', label: '子菜单操作' }] }],
    }}>
      <Button>展开菜单</Button>
    </Dropdown>
    <Select aria-label="选择方式" virtual={false} classNames={{ popup: { root: 'feature-select' } }}
      options={[{ value: 'auto', label: '自动' }]} />
  </TermousUiProvider>, { wrapper: WithoutMotion })
  const popupRootClass = termousPopupProps.classNames.root
  await user.click(screen.getByRole('button', { name: '展开菜单' }))
  const submenu = await screen.findByRole('menuitem', { name: /更多选项/ })
  expect(submenu.closest('.ant-dropdown')).toHaveClass(popupRootClass, 'feature-menu')
  await user.hover(submenu)
  const leaf = await screen.findByRole('menuitem', { name: '子菜单操作' })
  expect(leaf.closest('.ant-dropdown-menu-submenu-popup')).toHaveClass(popupRootClass)
  await user.click(screen.getByRole('combobox', { name: '选择方式' }))
  const option = await screen.findByRole('option', { name: '自动' })
  expect(option.closest('.ant-select-dropdown')).toHaveClass(popupRootClass, 'feature-select')
})

test.each(['dark', 'light'] as const)('%s 主题的悬浮提示保留公共和业务面板样式', async (theme) => {
  const user = userEvent.setup()
  render(<TermousUiProvider theme={theme} language="zh-CN">
    <Tooltip title="操作说明" classNames={{ root: 'feature-tooltip', container: 'feature-tooltip-surface' }}>
      <Button>查看说明</Button>
    </Tooltip>
  </TermousUiProvider>, { wrapper: WithoutMotion })
  await user.hover(screen.getByRole('button', { name: '查看说明' }))
  const popup = await findVisiblePopup()
  expect(popup.closest('.ant-tooltip')).toHaveClass(termousPopupProps.classNames.root, 'feature-tooltip')
  expect(popup).toHaveClass(termousPopupProps.classNames.container, 'feature-tooltip-surface')
  await user.unhover(screen.getByRole('button', { name: '查看说明' }))
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())
})

test('受控确认保留禁用按钮状态，不触发确认或取消回调', async () => {
  const user = userEvent.setup()
  const confirm = vi.fn()
  const cancel = vi.fn()
  render(<TermousUiProvider theme="dark" language="zh-CN">
    <Popconfirm open title="删除书签？" onConfirm={confirm} onCancel={cancel}
      okText="删除" cancelText="取消" okButtonProps={{ danger: true, disabled: true }}
      cancelButtonProps={{ disabled: true }}>
      <Button>删除书签</Button>
    </Popconfirm>
  </TermousUiProvider>, { wrapper: WithoutMotion })
  const popup = await findVisiblePopup()
  const confirmButton = within(popup).getByRole('button', { name: '删除' })
  const cancelButton = within(popup).getByRole('button', { name: '取消' })
  expect(confirmButton).toBeDisabled()
  expect(cancelButton).toBeDisabled()
  await user.click(confirmButton)
  await user.click(cancelButton)
  expect(confirm).not.toHaveBeenCalled()
  expect(cancel).not.toHaveBeenCalled()
  expect(popup).toBeVisible()
})

test('嵌套弹窗与抽屉只在面板上合并窗口命中样式，保留业务样式和关闭回调', async () => {
  const user = userEvent.setup()
  const close = { parent: vi.fn(), child: vi.fn(), drawer: vi.fn() }
  const panelClass = styles['overlay-panel']
  render(<TermousUiProvider theme="dark" language="zh-CN">
    <Modal open title="设置" footer={null} onCancel={close.parent} closable={{ 'aria-label': '关闭设置弹窗' }}>
      <Modal open title="添加客户端" footer={null} classNames={{ container: 'client-panel' }} onCancel={close.child}
        closable={{ 'aria-label': '关闭客户端弹窗' }} />
    </Modal>
    <Drawer open title="日志抽屉" classNames={{ section: 'logs-panel' }} onClose={close.drawer}
      closable={{ 'aria-label': '关闭日志抽屉' }} />
  </TermousUiProvider>, { wrapper: WithoutMotion })

  const parent = await screen.findByRole('button', { name: '关闭设置弹窗' })
  const child = screen.getByRole('button', { name: '关闭客户端弹窗' })
  const drawer = screen.getByRole('button', { name: '关闭日志抽屉' })
  expect(parent.closest('.ant-modal-container')).toHaveClass(panelClass)
  expect(child.closest('.ant-modal-container')).toHaveClass(panelClass, 'client-panel')
  expect(drawer.closest('.ant-drawer-section')).toHaveClass(panelClass, 'logs-panel')
  expect(drawer.closest<HTMLElement>('.ant-drawer-content-wrapper')?.style.boxShadow).toBe('var(--shadow-soft)')
  expect(document.querySelectorAll(`.ant-modal-mask.${panelClass}, .ant-drawer-mask.${panelClass}`)).toHaveLength(0)

  await user.click(child)
  await user.click(drawer)
  expect(close.child).toHaveBeenCalledOnce()
  expect(close.drawer).toHaveBeenCalledOnce()
  expect(close.parent).not.toHaveBeenCalled()
})

function ModalAction({ onConfirm }: { onConfirm: () => void }) {
  const { modal } = App.useApp()
  return <Button onClick={() => modal.confirm({ title: '确认操作？', onOk: onConfirm })}>显示确认</Button>
}

test('上下文确认弹窗继承语言和主题，取消不触发操作', async () => {
  const user = userEvent.setup()
  const confirm = vi.fn()
  const view = render(<TermousUiProvider theme="dark" language="zh-CN"><ModalAction onConfirm={confirm} /></TermousUiProvider>, { wrapper: WithoutMotion })
  await user.click(screen.getByRole('button', { name: '显示确认' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog.querySelector('.ant-modal-container')).toHaveClass(styles['overlay-panel'])
  expect(within(dialog).getByRole('button', { name: '确定' })).toBeInTheDocument()
  view.rerender(<TermousUiProvider theme="light" language="en-US"><ModalAction onConfirm={confirm} /></TermousUiProvider>)
  await user.click(await within(dialog).findByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(confirm).not.toHaveBeenCalled()
})
