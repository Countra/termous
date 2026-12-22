import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { buildProductTourSteps } from '../features/product-tour/model/productTourSteps'
import { resolveProductTourTarget } from '../features/product-tour/model/productTourTargets'
import { WorkbenchDetailsPanel } from '../widgets/workbench/ui/WorkbenchDetailsPanel'

it('工作站导览随侧栏切换定位可见标签或图标，不打开文件和笔记', () => {
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 32))
  const change = vi.fn()
  const panel = (collapsed: boolean) => <WorkbenchDetailsPanel activeKey="overview" collapsed={collapsed}
    resizing={false} onActiveKeyChange={change} onCollapsedChange={change} onResizePointerDown={change}
    panels={{
      overview: null, files: null, notes: null, system: null, processes: null, services: null, crontab: null,
      docker: null, firewall: null, forwards: null, aliases: null, snippets: null, monitor: () => null,
    }} />
  try {
    const view = render(panel(false))
    const steps = buildProductTourSteps(key => key, 'workstation')
    for (const collapsed of [false, true, false]) {
      view.rerender(panel(collapsed))
      for (const id of ['workbenchFiles', 'workbenchNotes']) {
        const step = steps.find(candidate => candidate.id === id)!
        const { element, description } = resolveProductTourTarget(step)
        expect(description).toBe(step.description)
        expect(element?.closest(collapsed ? 'button' : '[role="tab"]')).toBeInTheDocument()
      }
    }
    const notes = steps.find(step => step.id === 'workbenchNotes')!
    const label = resolveProductTourTarget(notes).element!
    expect(label.closest('.ant-tabs-nav-wrap')).toBeInTheDocument()
    const panelRoot = document.querySelector(notes.fallbackElement!)
    for (const left of [-120, 80]) {
      label.getBoundingClientRect = () => new DOMRect(left, 0, 50, 32)
      expect(resolveProductTourTarget(notes)).toEqual({ element: panelRoot, description: notes.fallbackDescription })
    }
    expect(change).not.toHaveBeenCalled()
  } finally {
    bounds.mockRestore()
  }
})
