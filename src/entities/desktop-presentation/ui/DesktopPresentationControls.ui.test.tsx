import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import { videoDefaultCapabilities, type PresentationState } from '@termous/remote-protocol/presentation'
import { DesktopPresentationControls } from './DesktopPresentationControls.tsx'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'zh-CN' } }) }))

function WithoutMotion({ children }: { children: ReactNode }) {
  return <ConfigProvider theme={{ token: { motion: false } }}>{children}</ConfigProvider>
}

test('中继限制与用户上限分别展示，不把安全降速显示为设置失败', () => {
  const changed = vi.fn()
  render(<DesktopPresentationControls state={{
    capabilities: videoDefaultCapabilities,
    requested: { kind: 'video', size: 'auto', bitrate: 100_000_000, framerate: 60 },
    applied: { width: 1920, height: 1080, bitrate: 24_000_000, framerate: 60 },
    transport: { revision: 2n, path: 'relay', bitrateLimit: 24_000_000 },
    status: 'confirmed', revision: 1n, configRevision: 3n,
  }} onChange={changed} />)
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  fireEvent.click(screen.getByText('连接信息', { selector: 'summary span' }))
  expect(screen.getByText('用户码率上限').nextElementSibling).toHaveTextContent('100 Mbps')
  expect(screen.getByText('协商码率上限').nextElementSibling).toHaveTextContent('100 Mbps')
  expect(screen.getByText('媒体路径').nextElementSibling).toHaveTextContent('中继')
  expect(screen.getByText('路径码率上限').nextElementSibling).toHaveTextContent('24 Mbps')
  expect(screen.getByText('当前编码预算').nextElementSibling).toHaveTextContent('60 fps · 24.00 Mbps')
  expect(screen.getByRole('status')).toHaveTextContent('设置已生效')
  expect(changed).not.toHaveBeenCalled()
})

test('忽略建议后关闭重开不再提示，其他会话与新建议仍可提示', async () => {
  const state: PresentationState = {
    capabilities: videoDefaultCapabilities, status: 'confirmed', revision: 1n, configRevision: 1n,
    stability: { revision: 1n, adviceRevision: 1n, decodeEpoch: 2n, confirmedDecodeEpoch: 2n,
      phase: 'stable', pressure: 'encoding', level: 51, networkEstimate: 1_000_000,
      suggested: { kind: 'video', size: '1080p', bitrate: 8_000_000, framerate: 30 },
    },
  }
  const changed = vi.fn()
  const { rerender } = render(<DesktopPresentationControls sessionKey="a:1" state={state} onChange={changed} />, {
    wrapper: WithoutMotion,
  })
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  fireEvent.click(screen.getByRole('button', { name: '保持当前配置' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  rerender(<DesktopPresentationControls sessionKey="a:1" state={{ ...state, stability: { ...state.stability!, revision: 2n } }} onChange={changed} />)
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.queryByRole('button', { name: '保持当前配置' })).toBeNull()
  rerender(<DesktopPresentationControls sessionKey="b:1" state={state} onChange={changed} />)
  expect(screen.getByRole('button', { name: '保持当前配置' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '保持当前配置' }))
  rerender(<DesktopPresentationControls sessionKey="b:1" state={{ ...state, stability: { ...state.stability!, revision: 3n, adviceRevision: 2n } }} onChange={changed} />)
  expect(screen.getByRole('button', { name: '保持当前配置' })).toBeInTheDocument()
  expect(changed).not.toHaveBeenCalled()
})

test('自动调整画质期间仅保留诊断，失败才提示用户处理', () => {
  const state: PresentationState = {
    capabilities: videoDefaultCapabilities, status: 'confirming', revision: 1n, configRevision: 2n,
    requested: { kind: 'video', size: 'auto', bitrate: 8_000_000, framerate: 30 },
    stability: { revision: 3n, adviceRevision: 1n, decodeEpoch: 2n, confirmedDecodeEpoch: 1n,
      phase: 'adjusting', pressure: 'encoding', level: 41, networkEstimate: 6_000_000 },
  }
  const changed = vi.fn()
  const view = render(<DesktopPresentationControls state={state} onChange={changed} />)
  expect(screen.queryByText('画质需确认')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.queryByRole('button', { name: '重试目标配置' })).toBeNull()
  view.rerender(<DesktopPresentationControls state={{ ...state, status: 'failed', stability: { ...state.stability!, phase: 'attention' } }} onChange={changed} />)
  expect(screen.getByRole('button', { name: '重试目标配置' })).toBeInTheDocument()
})

test('会话预设按可用上限展示和提交，手动微调后显示自定义', async () => {
  const changed = vi.fn()
  const state: PresentationState = {
    capabilities: { kind: 'video', available: true, dynamicSize: false, maxBitrate: 8_000_000, maxFramerate: 30 },
    requested: { kind: 'video', size: 'auto', bitrate: 4_000_000, framerate: 20 },
    status: 'confirmed', revision: 1n, configRevision: 1n,
  }
  const view = render(<DesktopPresentationControls state={state} onChange={changed} />, { wrapper: WithoutMotion })
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.getByRole('radio', { name: '均衡' })).toBeChecked()
  expect(screen.getByRole('combobox', { name: '分辨率上限' })).toBeDisabled()
  expect(screen.queryByText(/1440p/)).toBeNull()
  const clear = screen.getByRole('radio', { name: '清晰优先' })
  expect(clear).toHaveAccessibleDescription('自动 · 30 fps · 8 Mbps')
  fireEvent.click(clear)
  expect(changed).toHaveBeenLastCalledWith({ kind: 'video', size: 'auto', bitrate: 8_000_000, framerate: 30 })
  view.rerender(<DesktopPresentationControls state={{ ...state, requested: changed.mock.lastCall?.[0] }} onChange={changed} />)
  expect(clear).toBeChecked()
  fireEvent.change(screen.getByRole('spinbutton', { name: '帧率上限' }), { target: { value: '25' } })
  expect(changed).toHaveBeenLastCalledWith({ kind: 'video', size: 'auto', bitrate: 8_000_000, framerate: 25 })
  view.rerender(<DesktopPresentationControls state={{ ...state, requested: changed.mock.lastCall?.[0] }} onChange={changed} />)
  await waitFor(() => expect(screen.getByText('自定义')).toBeVisible())
  expect(screen.queryByRole('radio', { checked: true })).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: '省资源' }))
  expect(changed).toHaveBeenLastCalledWith({ kind: 'video', size: 'auto', bitrate: 2_000_000, framerate: 15 })
})

test('本地缩放独立于远端调节权限，连接摘要仅显示实测数据', async () => {
  const onScale = vi.fn(), onResize = vi.fn(), changed = vi.fn()
  const state: PresentationState = {
    capabilities: videoDefaultCapabilities,
    requested: { kind: 'video', size: '1440p', bitrate: 100_000_000, framerate: 60 },
    observed: { width: 1280, height: 720, framerate: 0 },
    status: 'confirmed', revision: 1n, configRevision: 1n,
  }
  const controls = (disabled: boolean) => <DesktopPresentationControls state={state} scale="fit" onScale={onScale}
    resizeSupported onResize={onResize} disabled={disabled} onChange={changed} />
  const view = render(controls(false), { wrapper: WithoutMotion })
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.getByRole('combobox', { name: '远端桌面分辨率' })).toBeDisabled()
  expect(screen.getByRole('radio', { name: '均衡' })).toBeEnabled()
  await waitFor(() => expect(screen.getByText('1280 × 720 · 0 fps', { selector: 'summary span' })).toBeVisible())
  view.rerender(controls(true))
  expect(screen.getByRole('radio', { name: '均衡' })).toBeDisabled()
  expect(screen.queryByText('连接信息')).toBeNull()
  expect(screen.queryByText('设置已生效')).toBeNull()
  fireEvent.click(screen.getByText('原始大小'))
  expect(onScale).toHaveBeenCalledWith('actual')
  expect(onResize).not.toHaveBeenCalled()
  expect(changed).not.toHaveBeenCalled()
})

test('远端未提供有效档位时不允许提交，恢复能力后可继续选择', () => {
  const changed = vi.fn()
  const state: PresentationState = {
    capabilities: { ...videoDefaultCapabilities, videoModes: [] },
    requested: { kind: 'video', size: 'auto', bitrate: 4_000_000, framerate: 20 },
    status: 'pending', revision: 1n, configRevision: 1n,
  }
  const view = render(<DesktopPresentationControls state={state} onChange={changed} />)
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.getByRole('radio', { name: '省资源' })).toBeDisabled()
  expect(screen.getByRole('spinbutton', { name: '码率上限' })).toBeDisabled()
  expect(screen.getByRole('combobox', { name: '分辨率上限' })).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('当前连接没有可用的画质档位')
  view.rerender(<DesktopPresentationControls state={{ ...state, capabilities: videoDefaultCapabilities }} onChange={changed} />)
  expect(changed).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('radio', { name: '省资源' }))
  expect(changed).toHaveBeenCalledExactlyOnceWith({ kind: 'video', size: '720p', bitrate: 2_000_000, framerate: 15 })
})

test('远端桌面尺寸等待确认，超时后可以重复选择，不影响画质参数', async () => {
  const user = userEvent.setup(), resize = vi.fn(), changed = vi.fn()
  const controls = (status: 'waiting' | 'pending' | 'timeout' | 'idle', width = 1600, height = 900) =>
    <DesktopPresentationControls resizeSupported resizeAvailable={status !== 'waiting'} onResize={resize} onChange={changed}
      resolution={{ supported: true, status, size: { width, height } }} />
  const view = render(controls('waiting'), { wrapper: WithoutMotion })
  await user.click(screen.getByRole('button', { name: '显示与画质' }))
  const selector = screen.getByRole('combobox', { name: '远端桌面分辨率' })
  expect(selector).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('等待桌面就绪并取得控制权')
  expect(screen.getByTitle('1600 × 900')).toContainElement(selector)
  view.rerender(controls('idle'))
  await user.click(selector)
  await user.click(screen.getByText('1280 × 720'))
  expect(resize).toHaveBeenCalledExactlyOnceWith(1280, 720)
  view.rerender(controls('pending'))
  expect(screen.getByRole('status')).toHaveTextContent('正在更改分辨率')
  expect(screen.getByTitle('1600 × 900')).toContainElement(selector)
  view.rerender(controls('timeout'))
  expect(screen.getByRole('status')).toHaveTextContent('分辨率尚未确认')
  await user.click(selector)
  await user.click(screen.getByText('1280 × 720'))
  expect(resize).toHaveBeenCalledTimes(2)
  view.rerender(controls('idle', 1280, 720))
  expect(selector.closest('[title]')).toHaveAttribute('title', '1280 × 720')
  expect(screen.queryByRole('status')).toBeNull()
  expect(changed).not.toHaveBeenCalled()
})

test('旧端已关闭视频调整时不把残留的视频请求当成像素能力', () => {
  const changed = vi.fn()
  render(<DesktopPresentationControls state={{
    capabilities: { kind: 'pixels', available: false, reason: 'desktop_video_reconfigure_unsupported', maxUpdateRate: 0 },
    requested: { kind: 'video', size: 'auto', bitrate: 8_000_000, framerate: 30 },
    status: 'confirmed', revision: 1n, configRevision: 1n,
  }} onChange={changed} />)
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.getByText(/远端版本不支持调整/)).toBeInTheDocument()
  expect(screen.queryByRole('radiogroup')).toBeNull()
  expect(screen.queryByText('设置已生效')).toBeNull()
  expect(changed).not.toHaveBeenCalled()
})

test('像素和 VNC 会话使用各自的参数，切换时不沿用上一会话的方案', () => {
  const changed = vi.fn()
  const state: PresentationState = {
    capabilities: { kind: 'pixels', available: true, maxUpdateRate: 24 },
    requested: { kind: 'pixels', updateRateLimit: 20 }, observed: {},
    status: 'applied', revision: 1n, configRevision: 1n,
  }
  const view = render(<DesktopPresentationControls state={state} onChange={changed} />)
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.queryByText('连接信息')).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: '流畅优先' }))
  expect(changed).toHaveBeenLastCalledWith({ kind: 'pixels', updateRateLimit: 24 })
  view.rerender(<DesktopPresentationControls state={{
    ...state, capabilities: { kind: 'rfb', available: true }, requested: { kind: 'rfb', quality: 9, compression: 2 },
    status: 'preference_sent',
  }} onChange={changed} />)
  expect(screen.queryByText('更新频率上限')).toBeNull()
  expect(screen.getByRole('radio', { name: '清晰优先' })).toBeChecked()
  expect(screen.getByRole('status')).toHaveTextContent('以远端支持为准')
  fireEvent.click(screen.getByRole('radio', { name: '省资源' }))
  expect(changed).toHaveBeenLastCalledWith({ kind: 'rfb', quality: 3, compression: 6 })
})
