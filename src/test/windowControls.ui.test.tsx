import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { WindowControls } from '#app/app-shell'

const testState = vi.hoisted(() => ({
  requestClose: vi.fn<() => Promise<boolean>>(),
  confirmClose: vi.fn<() => Promise<boolean>>(),
}))

vi.mock('#shared/bridge', () => ({
  getTermousBridge: () => ({
    windowControls: {
      ...testState,
      isMaximized: async () => false,
      minimize: async () => true,
      onMaximizeState: () => () => undefined,
      toggleMaximize: async () => false,
    },
  }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

beforeEach(() => {
  testState.requestClose.mockReset()
  testState.confirmClose.mockReset()
})

test('标题栏关闭只发起主进程退出请求', async () => {
  testState.requestClose.mockResolvedValue(true)
  render(<WindowControls />)
  fireEvent.click(screen.getByRole('button', { name: 'app.close' }))
  await waitFor(() => expect(testState.requestClose).toHaveBeenCalledTimes(1))
  expect(testState.confirmClose).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('窗口请求失败时反馈错误并允许重试', async () => {
  const error = new Error('fixture')
  const onCloseError = vi.fn()
  testState.requestClose.mockRejectedValueOnce(error).mockResolvedValueOnce(true)
  render(<WindowControls onCloseError={onCloseError} />)
  const button = screen.getByRole('button', { name: 'app.close' })
  fireEvent.click(button)
  await waitFor(() => expect(onCloseError).toHaveBeenCalledWith(error))
  fireEvent.click(button)
  await waitFor(() => expect(testState.requestClose).toHaveBeenCalledTimes(2))
})
