import { App as AntdApp, ConfigProvider } from 'antd'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import type { AgentWorkspaceModelOption } from '../model/types.ts'
import { AgentResponseOptionsMenu } from './AgentResponseOptionsMenu.tsx'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

type Props = ComponentProps<typeof AgentResponseOptionsMenu>

function model(overrides: Partial<AgentWorkspaceModelOption> = {}): AgentWorkspaceModelOption {
  return {
    id: 'model-one', remote_model_id: 'remote-one', display_name: '模型一',
    provider_id: 'provider-one', provider_name: '服务一', source: 'manual',
    supports_images: true, reasoning_control: 'none', supported_reasoning_levels: ['off'],
    effective_default_reasoning_level: 'off', effective_context_window_tokens: 8192,
    effective_max_output_tokens: 1024, runnable: true, ...overrides,
  }
}

function fixture(overrides: Partial<Props> = {}) {
  const props: Props = {
    models: [model()], selectedModelId: 'model-one', defaultModelId: 'model-one',
    selectedReasoningLevel: 'off', supportedReasoningLevels: ['off'],
    modelSelectionDisabled: false, reasoningSelectionDisabled: false,
    onModelChange: vi.fn(), onReasoningChange: vi.fn(), onReset: vi.fn(), onOpenSettings: vi.fn(),
    ...overrides,
  }
  const view = render(<AgentResponseOptionsMenu {...props} />, {
    wrapper: ({ children }) => <ConfigProvider theme={{ token: { motion: false } }}><AntdApp>{children}</AntdApp></ConfigProvider>,
  })
  return { ...view, props, user: userEvent.setup() }
}

async function openModels(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'agent.composer.responseOptions' }))
  await user.click(screen.getByRole('menuitem', { name: 'agent.header.model' }))
  return screen.getByRole('menu', { name: 'agent.header.model' })
}

it.each(['provider_disabled', 'catalog_stale', 'missing', undefined] as const)('已配置但不可用的模型展示原因 %s，并保持禁用', async reason => {
  const view = fixture({ models: [model({ runnable: false, unavailable_reason: reason })] })
  const expectedReason = reason ?? 'unknown'
  expect(screen.getByRole('button', { name: 'agent.composer.responseOptions' }))
    .toHaveTextContent(/^remote-one$/)
  const menu = await openModels(view.user)
  expect(screen.queryByRole('group', { name: 'agent.composer.currentModelSelection' })).not.toBeInTheDocument()
  const option = within(menu).getByRole('menuitemradio', { name: `remote-one · agent.header.modelUnavailableReason.${expectedReason}` })
  expect(option).toHaveAttribute('aria-disabled', 'true')
  expect(option).toHaveTextContent(`agent.header.modelUnavailableReason.${expectedReason}`)
  await view.user.click(option)
  expect(view.props.onModelChange).not.toHaveBeenCalled()
  fireEvent.focus(option)
  const details = await screen.findByRole('group', { name: 'agent.composer.modelDetails' })
  expect(within(details).getByText(`agent.header.modelUnavailableHint.${expectedReason}`)).toBeInTheDocument()
})

it('菜单打开时删除当前模型，将其单独保留并允许明确切换到其他模型', async () => {
  const available = model({ id: 'model-two', remote_model_id: 'remote-two' })
  const view = fixture({ models: [model(), available] })
  const menu = await openModels(view.user)
  view.rerender(<AgentResponseOptionsMenu {...view.props} models={[
    model({ runnable: false, unavailable_reason: 'removed' }), available,
    model({ id: 'model-old', remote_model_id: 'removed-other', runnable: false, unavailable_reason: 'removed' }),
  ]} />)

  const retained = within(menu).getByRole('group', { name: 'agent.composer.currentModelSelection' })
  const removed = within(retained).getByRole('menuitemradio')
  expect(removed).toHaveAttribute('aria-checked', 'true')
  expect(removed).toHaveAttribute('aria-disabled', 'true')
  expect(removed).toHaveTextContent('agent.header.modelUnavailableReason.removed')
  expect(within(menu).queryByText('removed-other')).not.toBeInTheDocument()
  const catalog = menu.querySelector<HTMLElement>('[data-virtual-model-list]')!
  expect(within(catalog).queryByText('remote-one')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'agent.composer.responseOptions' }))
    .toHaveTextContent(/^remote-one$/)
  expect(screen.getByRole('menuitem', { name: 'agent.header.manageModels' })).toBeEnabled()
  expect(view.props.onModelChange).not.toHaveBeenCalled()
  expect(view.props.onReset).not.toHaveBeenCalled()
  await view.user.click(within(menu).getByRole('menuitemradio', { name: 'remote-two' }))
  expect(view.props.onModelChange).toHaveBeenCalledExactlyOnceWith('model-two')
})

it('恢复当前模型后即时回到可选目录，移除提示消失且不会自动切换模型', async () => {
  const view = fixture({ models: [model({ runnable: false, unavailable_reason: 'removed' })] })
  const menu = await openModels(view.user)
  view.rerender(<AgentResponseOptionsMenu {...view.props} models={[model()]} />)
  expect(within(menu).queryByRole('group', { name: 'agent.composer.currentModelSelection' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'agent.composer.responseOptions' }))
    .not.toHaveTextContent('agent.header.modelUnavailableReason.removed')
  const option = within(menu).getByRole('menuitemradio', { name: 'remote-one' })
  expect(option).toHaveAttribute('aria-disabled', 'false')
  expect(view.props.onModelChange).not.toHaveBeenCalled()
  await view.user.click(option)
  expect(view.props.onModelChange).toHaveBeenCalledExactlyOnceWith('model-one')
})

it('模型目录缩减后保留仍有筛选内容的搜索框，清空后可以选择剩余模型', async () => {
  const models = Array.from({ length: 10 }, (_, index) => model({
    id: `model-${index}`, remote_model_id: `remote-${index}`,
  }))
  const view = fixture({ models, selectedModelId: models[0].id })
  const menu = await openModels(view.user)
  await view.user.type(within(menu).getByRole('textbox', { name: 'agent.composer.modelSearch' }), 'remote-9')
  expect(within(menu).getByRole('menuitemradio', { name: 'remote-9' })).toBeInTheDocument()

  view.rerender(<AgentResponseOptionsMenu {...view.props} models={models.slice(0, 2)} />)
  const search = within(menu).getByRole('textbox', { name: 'agent.composer.modelSearch' })
  expect(search).toHaveValue('remote-9')
  expect(within(menu).getByText('agent.composer.noMatchingModels')).toBeInTheDocument()
  await view.user.clear(search)
  expect(within(menu).queryByRole('textbox')).not.toBeInTheDocument()
  await view.user.click(within(menu).getByRole('menuitemradio', { name: 'remote-1' }))
  expect(view.props.onModelChange).toHaveBeenCalledExactlyOnceWith('model-1')
})

it('配置缺失仅展示真实历史名称和原因，不伪造模型来源、能力或远程目录状态', async () => {
  const view = fixture({ models: [], fallbackModelName: 'historical-id', fallbackModelAlias: '历史模型', fallbackProviderName: '历史服务' })
  const menu = await openModels(view.user)
  const retained = within(menu).getByRole('group', { name: 'agent.composer.currentModelSelection' })
  const option = within(retained).getByRole('menuitemradio', {
    name: 'historical-id · agent.header.modelUnavailableReason.configuration_missing',
  })
  expect(within(menu).getByText('agent.composer.noConfiguredModels')).toBeInTheDocument()
  fireEvent.focus(option)
  const details = await screen.findByRole('group', { name: 'agent.composer.modelDetails' })
  expect(within(details).getByText('历史模型')).toBeInTheDocument()
  expect(within(details).getByText('历史服务')).toBeInTheDocument()
  expect(within(details).getByText('agent.header.modelUnavailableHint.configuration_missing')).toBeInTheDocument()
  expect(within(details).queryByText('agent.composer.modelSource.sync')).not.toBeInTheDocument()
  expect(within(details).queryByText('agent.composer.imagesUnsupported')).not.toBeInTheDocument()
  expect(within(details).queryByText('agent.composer.contextBudget')).not.toBeInTheDocument()
  await view.user.click(screen.getByRole('menuitem', { name: 'agent.header.manageModels' }))
  expect(view.props.onOpenSettings).toHaveBeenCalledOnce()
})

it('只剩非当前已移除模型时按空目录处理，管理入口直接打开设置', async () => {
  const view = fixture({ selectedModelId: undefined, models: [model({ runnable: false, unavailable_reason: 'removed' })] })
  expect(screen.queryByRole('button', { name: 'agent.composer.responseOptions' })).not.toBeInTheDocument()
  await view.user.click(screen.getByRole('button', { name: 'agent.header.configureProvider' }))
  expect(view.props.onOpenSettings).toHaveBeenCalledOnce()
})

it('尚未选择且目录全部不可用时展示明确的引导，保留具体原因供检查', async () => {
  const view = fixture({ selectedModelId: undefined, models: [model({ runnable: false, unavailable_reason: 'provider_disabled' })] })
  const menu = await openModels(view.user)
  expect(screen.getByText('agent.composer.noAvailableModels')).toBeInTheDocument()
  expect(within(menu).getByText('agent.header.modelUnavailableReason.provider_disabled')).toBeInTheDocument()
  await view.user.click(screen.getByRole('menuitem', { name: 'agent.header.configureProvider' }))
  expect(view.props.onOpenSettings).toHaveBeenCalledOnce()
})
