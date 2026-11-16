import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CodingAgentFailureNotice } from './CodingAgentFailureNotice'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test('执行失败显示具体原因和 HTTP 状态，原生重试不显示为任务已失败', () => {
  const failure = { turn_id: 'turn', message: 'This account only allows Codex official clients', http_status: 403, will_retry: false }
  const view = render(<CodingAgentFailureNotice status="systemError" failure={failure} />)
  expect(screen.getByText('codingAgent.turnFailed · HTTP 403')).toBeVisible()
  expect(screen.getByText(failure.message)).toBeVisible()
  expect(screen.getByText('codingAgent.providerForbidden')).toBeVisible()
  view.rerender(<CodingAgentFailureNotice status="active" failure={{ ...failure, will_retry: true }} />)
  expect(screen.getByText('codingAgent.nativeRetrying · HTTP 403')).toBeVisible()
  expect(screen.queryByText('codingAgent.turnFailed · HTTP 403')).not.toBeInTheDocument()
  view.rerender(<CodingAgentFailureNotice status="completed" />)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('原生未提供错误详情时明确提示状态未知，不显示空白会话', () => {
  render(<CodingAgentFailureNotice status="systemError" />)
  expect(screen.getByText('codingAgent.failureUnknown')).toBeVisible()
})
