import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, waitFor } from '@testing-library/react'
import { ProductTourEngine } from './ProductTourEngine.ts'
import { buildProductTourSteps } from './productTourSteps.ts'
import { resolveProductTourTarget } from './productTourTargets.ts'
import type { ProductTourStep } from './productTourTypes.ts'

const step: ProductTourStep = {
  id: 'agentExtensions', title: '会话扩展', description: '选择当前会话的扩展。',
  element: '[data-tour="detail"]', fallbackElement: '[data-tour="workspace"]', fallbackDescription: '进入可用会话后再选择扩展。',
}
let engine: ProductTourEngine | undefined

function createEngine(steps: ProductTourStep[]) {
  return new ProductTourEngine({
    steps,
    labels: { next: 'next', previous: 'previous', done: 'done', close: 'close', skip: 'skip', progress: '{{current}} / {{total}}' },
    styles: { popover: 'tour-popover', popoverMeta: 'tour-meta', skipButton: 'tour-skip' },
    completionStore: { readCompletedVersion: () => null, writeCompletedVersion: () => true },
    prepareStep: () => true, isBlocked: () => false, isTransitionBlocked: () => false,
    onBlocked: vi.fn(), onError: vi.fn(), onActiveChange: vi.fn(), onCompleted: vi.fn(),
  })
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 40))
  document.body.innerHTML = '<section data-tour="workspace"><button data-tour="detail"></button></section>'
})
afterEach(() => { engine?.dispose(); engine = undefined; document.body.replaceChildren(); vi.restoreAllMocks() })

it.each(['hidden', 'inert', 'aria-hidden', 'disabled', 'aria-disabled'] as const)('%s 目标退回父级并使用条件说明', attribute => {
  const detail = document.querySelector('button')!
  detail.setAttribute(attribute, attribute.startsWith('aria') ? 'true' : '')
  expect(resolveProductTourTarget(step)).toEqual({ element: document.querySelector('section'), description: step.fallbackDescription })
  detail.removeAttribute(attribute)
  expect(resolveProductTourTarget(step)).toEqual({ element: detail, description: step.description })
})

it.each([
  ['workbenchFiles', 'workbench-tools', 'workbench-files'],
  ['workbenchNotes', 'workbench-tools', 'workbench-notes'],
  ['automationSource', 'automation-workspace', 'automation-source'],
  ['automationTrial', 'automation-workspace', 'automation-trial'],
  ['remoteAutomation', 'account-workspace', 'remote-access'],
])('%s 在入口缺失、隐藏或禁用时只讲解外层区域', (id, parent, anchor) => {
  const item = buildProductTourSteps(key => key, 'highlights').find(candidate => candidate.id === id)!
  const panel = document.querySelector('section')!
  panel.dataset.tour = parent
  const button = panel.querySelector('button')!
  button.dataset.tour = anchor
  expect(resolveProductTourTarget(item)).toEqual({ element: button, description: item.description })
  button.disabled = true
  expect(resolveProductTourTarget(item)).toEqual({ element: panel, description: item.fallbackDescription })
  button.disabled = false
  button.hidden = true
  expect(resolveProductTourTarget(item).element).toBe(panel)
  button.remove()
  expect(resolveProductTourTarget(item).element).toBe(panel)
})

it('排除缓存页签与不可见父级，所有目标不可用时居中说明', () => {
  const workspace = document.querySelector('section')!
  workspace.setAttribute('aria-hidden', 'true')
  expect(resolveProductTourTarget(step)).toEqual({ element: undefined, description: step.fallbackDescription })
  const active = workspace.cloneNode(true) as HTMLElement
  active.removeAttribute('aria-hidden')
  document.body.append(active)
  expect(resolveProductTourTarget(step).element).toBe(active.querySelector('button'))
})

it('允许定位包含禁用子控件的说明区域，不将其误认为可点击按钮', () => {
  const detail = document.querySelector('button')!
  detail.disabled = true
  expect(resolveProductTourTarget({ ...step, element: '[data-tour="workspace"]' }).description).toBe(step.description)
})

it('命令台收起或没有可执行目标时讲解展开入口，环境可用后再定位执行方式', () => {
  const mode = buildProductTourSteps(key => key, 'commands').find(item => item.id === 'commandEnvironment')!
  document.body.innerHTML = `
    <div inert><button data-tour="command-environment" disabled></button></div>
    <footer><button data-tour="command-console"></button></footer>`
  const trigger = document.querySelector('footer button')
  const picker = document.querySelector('div button') as HTMLButtonElement
  const fallback = { element: trigger, description: mode.fallbackDescription }
  expect(resolveProductTourTarget(mode)).toEqual(fallback)
  picker.disabled = false
  expect(resolveProductTourTarget(mode)).toEqual(fallback)
  picker.parentElement!.removeAttribute('inert')
  expect(resolveProductTourTarget(mode)).toEqual({ element: picker, description: mode.description })
})

it('目录挂载不可用时讲解文件工作区，可用后定位列表右键区域', () => {
  const mount = buildProductTourSteps(key => key, 'files').find(item => item.id === 'filesMountDirectory')!
  document.body.innerHTML = '<section data-tour="files-workspace"><div></div></section>'
  const workspace = document.querySelector('section')!
  const list = workspace.querySelector('div')!
  expect(resolveProductTourTarget(mount)).toEqual({ element: workspace, description: mount.fallbackDescription })
  list.dataset.tour = 'files-mount-directory'
  expect(resolveProductTourTarget(mount)).toEqual({ element: list, description: mount.description })
})

it('远程桌面的显示设置不误选设备远控中的同名控件', () => {
  const display = buildProductTourSteps(key => key, 'desktop').find(item => item.id === 'desktopPresentation')!
  document.body.innerHTML = `
    <button data-tour="desktop-presentation"></button>
    <section data-tour="desktop-workspace"><button data-tour="desktop-presentation" disabled></button></section>`
  const workspace = document.querySelector('section')!
  const button = workspace.querySelector('button')!
  expect(resolveProductTourTarget(display)).toEqual({ element: workspace, description: display.fallbackDescription })
  button.disabled = false
  expect(resolveProductTourTarget(display).element).toBe(button)
})

it('笔记侧栏收起或编辑器未打开时，定位到对应的备用入口', () => {
  document.body.innerHTML = `
    <section data-tour="notes-workspace">
      <button data-tour="notes-sidebar-toggle"></button>
      <aside data-tour="notes-sidebar" inert></aside>
    </section>`
  const [library, editing, forwarding] = buildProductTourSteps(key => key, 'notes')
  const workspace = document.querySelector('section')!
  const sidebar = document.querySelector('aside')!
  expect(resolveProductTourTarget(library)).toEqual({ element: document.querySelector('button'), description: library.fallbackDescription })
  for (const step of [editing, forwarding]) {
    expect(resolveProductTourTarget(step)).toEqual({ element: workspace, description: step.fallbackDescription })
  }
  sidebar.removeAttribute('inert')
  workspace.insertAdjacentHTML('beforeend', '<div data-tour="note-editor-toolbar"><button data-tour="note-editor-insert"></button></div>')
  expect(resolveProductTourTarget(library).element).toBe(sidebar)
  expect(resolveProductTourTarget(editing).element).toBe(workspace.querySelector('[data-tour="note-editor-toolbar"]'))
  expect(resolveProductTourTarget(forwarding).description).toBe(forwarding.description)
})

it('编程智能体在本机和跨设备视图分别定位可见区域', () => {
  document.body.innerHTML = `
    <main data-tour="coding-agent-workspace">
      <section data-tour="coding-agent-local"><button data-tour="coding-agent-cross-device"></button></section>
      <section data-tour="coding-agent-inbox" hidden></section>
    </main>`
  const coding = buildProductTourSteps(key => key, 'codingAgent')
  const intro = coding.find(item => item.id === 'codingAgent')!
  const crossDevice = coding.find(item => item.id === 'codingAgentCrossDevice')!
  const receipts = coding.find(item => item.id === 'codingAgentReceipts')!
  const local = document.querySelector<HTMLElement>('[data-tour="coding-agent-local"]')!
  const inbox = document.querySelector<HTMLElement>('[data-tour="coding-agent-inbox"]')!
  expect(resolveProductTourTarget(intro)).toEqual({ element: local, description: intro.description })
  expect(resolveProductTourTarget(crossDevice).element).toBe(local.querySelector('button'))
  expect(resolveProductTourTarget(receipts).description).toBe(receipts.fallbackDescription)
  local.insertAdjacentHTML('beforeend', '<button data-tour="coding-agent-receipts"></button>')
  expect(resolveProductTourTarget(receipts).description).toBe(receipts.description)

  local.hidden = true
  inbox.hidden = false
  expect(resolveProductTourTarget(intro)).toEqual({ element: document.querySelector('main'), description: intro.fallbackDescription })
  expect(resolveProductTourTarget(crossDevice).element).toBe(inbox)
  expect(resolveProductTourTarget(receipts).description).toBe(receipts.fallbackDescription)
})

it.each(['关闭', '卸载'] as const)('真实 Driver %s 后恢复功能按钮原有的 ARIA 属性', async ending => {
  const target = document.querySelector('button')!
  target.setAttribute('aria-haspopup', 'menu')
  target.setAttribute('aria-expanded', 'false')
  target.setAttribute('aria-controls', 'original-menu')
  engine = createEngine([step, { ...step, id: 'agentWorkspace', element: '[data-tour="workspace"]' }])
  await engine.start()
  await waitFor(() => expect(document.querySelector('[aria-label="next"]')).not.toBeDisabled())
  if (ending === '关闭') {
    fireEvent.click(document.querySelector('[aria-label="close"]')!)
  } else {
    engine.dispose()
  }
  expect(target).toHaveAttribute('aria-haspopup', 'menu')
  expect(target).toHaveAttribute('aria-expanded', 'false')
  expect(target).toHaveAttribute('aria-controls', 'original-menu')
  expect(document.querySelector('.driver-active-element')).toBeNull()
})

it('切换步骤及重复高亮同一目标后仍保留原属性，不留下向导临时属性', async () => {
  const target = document.querySelector('button')!
  target.setAttribute('aria-expanded', 'false')
  engine = createEngine([step, { ...step, id: 'agentWorkspace' }, { ...step, id: 'agent', element: '[data-tour="workspace"]' }])
  await engine.start()
  await waitFor(() => expect(document.querySelector('[aria-label="next"]')).not.toBeDisabled())
  fireEvent.click(document.querySelector('[aria-label="next"]')!)
  await waitFor(() => expect(document.querySelector('[data-product-tour-step="agentWorkspace"]')).toHaveAttribute('aria-busy', 'false'))
  fireEvent.click(document.querySelector('[aria-label="next"]')!)
  await waitFor(() => expect(document.querySelector('[data-product-tour-step="agent"]')).toHaveAttribute('aria-busy', 'false'))
  expect(target).toHaveAttribute('aria-expanded', 'false')
  expect(target).not.toHaveAttribute('aria-haspopup')
  expect(target).not.toHaveAttribute('aria-controls')
  engine.dispose()
  expect(document.querySelector('section')).not.toHaveAttribute('aria-haspopup')
})
