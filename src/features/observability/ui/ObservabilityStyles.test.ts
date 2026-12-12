import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const styleUrl = new URL('./Observability.module.scss', import.meta.url)
const source = readFileSync(fileURLToPath(styleUrl), 'utf8')
const monitorStyles = readFileSync(new URL('./SystemMonitorPanel.module.scss', import.meta.url), 'utf8')
const processSource = readFileSync(
  fileURLToPath(new URL('./ProcessPanel.tsx', import.meta.url)),
  'utf8',
)
const resultsSource = readFileSync(new URL('./ProcessResults.tsx', import.meta.url), 'utf8')
const throughputSource = readFileSync(new URL('./MonitorThroughput.tsx', import.meta.url), 'utf8')
const monitorSelectSource = readFileSync(new URL('./monitorSelect.ts', import.meta.url), 'utf8')
const chartSource = readFileSync(new URL('./monitorChartOptions.ts', import.meta.url), 'utf8')

test('监控与进程面板使用私有 Module 类并局部约束 Portal', () => {
  assert.doesNotMatch(source, /stylelint-disable[^\n]*termous\/no-unscoped-global/)
  assert.doesNotMatch(source, /:global\s*\{/)
  assert.doesNotMatch(source, /\.process-filter-popover:global\(\.ant-popover\)/)
  assert.match(monitorStyles, /\.select-menu :global\(\.ant-select-item-option-content\)/)
  assert.match(monitorStyles, /\.time-chart:global\(\.echart-view\)/)
  assert.match(processSource, /<FilterPopover/)
  assert.match(resultsSource, /styles\['process-state-tooltip-root'\]/)
  assert.match(monitorSelectSource, /popupClassName: styles\['select-menu'\]/)
  assert.match(chartSource, /className: styles\['chart-tooltip'\]/)
})

test('监控以面板宽度响应式切换，并约束逐核列表滚动', () => {
  assert.match(monitorStyles, /container: system-monitor \/ inline-size/)
  assert.match(monitorStyles, /@container system-monitor \(min-width:/)
  assert.match(monitorStyles, /\.cpu-core-list\s*\{[^}]*overflow:\s*hidden auto/)
})

test('进程终止按钮保留尺寸，并抵御后加载的通用按钮规则', () => {
  assert.match(
    source,
    /\.process-panel \.process-terminate-button:global\(\.ant-btn\)\s*\{[\s\S]*height:\s*34px/,
  )
})

test('跨模块 Select 与 Tooltip 规则由共享 Module 持有', () => {
  const selectStyles = readFileSync(
    fileURLToPath(new URL('../../../shared/ui/CustomSelect.module.scss', import.meta.url)),
    'utf8',
  )
  const primitiveStyles = readFileSync(
    fileURLToPath(new URL('../../../shared/ui/Primitives.module.scss', import.meta.url)),
    'utf8',
  )

  assert.doesNotMatch(source, /^\.termous-(?:select-dropdown|tooltip)/m)
  assert.match(selectStyles, /^\.select-dropdown:global\(\.ant-select-dropdown\)/m)
  assert.match(primitiveStyles, /^\.tooltip:global\(\.ant-tooltip\)/m)
  assert.match(throughputSource, /<SelectControl/)
  assert.match(throughputSource, /<Tooltip title=/)
})
