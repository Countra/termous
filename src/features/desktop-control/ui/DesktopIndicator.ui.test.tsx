import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { DesktopControlPresentation, DesktopIndicatorState } from '#common/contracts'
import { DesktopIndicator } from './DesktopIndicator'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const device = { id: 'device-987654', name: 'CountRa的MacBook Air' }
const control: DesktopControlPresentation = {
  source: 'remote', active: true, reference: 'a'.repeat(64), name: '远控客户端', remote_device: device,
  target: { kind: 'host_desktop', instance_id: 'capture', host: { kind: 'screen', id: 'screen', title: '主显示器', generation: 1 } },
}

function indicator(role: DesktopIndicatorState['role'], overrides: Partial<DesktopControlPresentation> = {}) {
  const state: DesktopIndicatorState = {
    role, revision: 1, instance_id: 'core', theme: 'dark', language: 'zh-CN', control: { ...control, ...overrides },
  }
  return <DesktopIndicator state={state} bridge={{ state: async () => state, subscribe: () => () => {}, reclaim: vi.fn() }} />
}

test.each(['badge', 'window'] as const)('%s 只展示设备名，完整身份和目标保留在收回条', role => {
  const view = render(indicator(role, { remote_device: { ...device, name: `  ${device.name}  ` } }))
  expect(view.container.textContent).toBe(device.name)
  view.rerender(indicator('bar'))
  expect(screen.getByTitle(`${device.name} · ${device.id} · 主显示器`)).toBeVisible()
})

test.each([undefined, '   ', device.id])('设备名不可用时使用来源短标签，徽标不回退到标识符 %s', name => {
  const view = render(indicator('badge', { remote_device: { id: device.id, name } }))
  expect(view.container.textContent).toBe('remoteDesktop.automation.badge.remote')
  view.rerender(indicator('bar', { remote_device: { id: device.id, name } }))
  expect(screen.getByTitle(`${device.id} · 主显示器`)).toBeVisible()
})

test.each(['agent', 'workflow', 'mcp'])('%s 托管沿用来源短标签', source => {
  const view = render(indicator('badge', { source }))
  expect(view.container.textContent).toBe(`remoteDesktop.automation.badge.${source}`)
})
