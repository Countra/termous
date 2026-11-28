import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { WorkbenchCompose } from './WorkbenchCompose'

const upload = vi.hoisted(() => vi.fn<() => Promise<string[]>>())
vi.mock('./useRemoteDraftAttachments', () => ({ useRemoteDraftAttachments: () => ({
  files: [], progress: '', upload, clear: vi.fn()
}) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test.each(['readonly', 'unmount', 'queue'])('准备附件期间变为 %s 时，禁止再发送旧请求', async change => {
  let finish!: (value: string[]) => void
  upload.mockImplementationOnce(() => new Promise<string[]>(resolve => { finish = resolve }))
  const onSubmit = vi.fn(), onError = vi.fn()
  const props = { onSubmit, onError, allowPlan: false, placeholder: 'Task', optionsKey: 'send' }
  const view = render(<WorkbenchCompose {...props} />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Keep my draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  if (change === 'unmount') view.unmount()
  else view.rerender(<WorkbenchCompose {...props} disabled={change === 'readonly'} optionsKey={change === 'queue' ? 'queue' : 'send'} />)
  await act(async () => finish(['uploaded-file']))
  expect(onSubmit).not.toHaveBeenCalled()
  if (change !== 'unmount') {
    expect(screen.getByRole('textbox')).toHaveValue('Keep my draft')
    expect(onError).toHaveBeenCalledWith('coding_state_changed')
  }
})
