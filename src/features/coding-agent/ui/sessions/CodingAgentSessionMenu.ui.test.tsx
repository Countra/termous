import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, it, vi } from 'vitest'
import { CodingAgentSessionMenu } from './CodingAgentSessionMenu'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const label = 'codingAgent.sessionActions'

function setup() {
  const user = userEvent.setup()
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <CodingAgentSessionMenu archived={false} onAction={vi.fn()} />
  </ConfigProvider>)
  return { user, trigger: screen.getByRole('button', { name: label }) }
}

it('悬浮提示已显示时单击会收起提示，关闭菜单后可再次悬浮查看', async () => {
  const { user, trigger } = setup()
  await user.hover(trigger)
  expect(await screen.findByRole('tooltip')).toHaveTextContent(label)

  fireEvent.click(trigger)
  await waitFor(() => expect(screen.getByRole('menu')).toBeVisible())
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())

  await user.click(trigger)
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await user.unhover(trigger)
  await user.hover(trigger)
  expect(await screen.findByRole('tooltip')).toHaveTextContent(label)
})

it('键盘聚焦时可读到提示，打开菜单后收起提示并可用 Esc 回焦', async () => {
  const { user, trigger } = setup()
  await user.tab()
  expect(trigger).toHaveFocus()
  expect(await screen.findByRole('tooltip')).toHaveTextContent(label)

  await user.keyboard('{Enter}')
  const menu = await screen.findByRole('menu')
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())
  fireEvent.keyDown(menu, { key: 'Escape' })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger).toHaveFocus()
})
