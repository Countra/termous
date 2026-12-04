import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

function readSource(relativePath: string) {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8')
}

const appShellSource = readSource('../app/app-shell/ui/AppShell.tsx')
const topbarConnectionSource = readSource('../app/app-shell/ui/TopbarConnectionButton.tsx')
const windowControlsSource = readSource('../app/app-shell/ui/WindowControls.tsx')
const appSource = readSource('../app/main/App.tsx')
const coreFatalSource = readSource('../app/main/CoreFatalDialog.tsx')
const appShellStyles = readSource('../app/app-shell/ui/AppShell.module.scss')
const windowControlsStyles = readSource('../shared/ui/WindowControls.module.scss')
const appStyles = readSource('../app/main/App.module.scss')

test('应用壳层使用共置样式，窗口控制复用共享 SCSS Modules', () => {
  assert.match(appShellSource, /import styles from '\.\/AppShell\.module\.scss'/)
  assert.match(appShellSource, /import\s*\{[^}]*\bcontextActionMenuPopupClassName\b[^}]*\}\s*from '#shared\/ui'/)
  assert.match(appShellSource, /styles\['app-shell'\]/)
  assert.match(appShellSource, /<TopbarConnectionButton\b/)
  assert.match(topbarConnectionSource, /import styles from '\.\/TopbarConnectionButton\.module\.scss'/)
  assert.match(topbarConnectionSource, /<ActionDropdown\b/)
  assert.match(windowControlsSource, /windowControlStyles as styles/)
  assert.match(windowControlsSource, /styles\['window-controls'\]/)
  assert.match(appSource, /styles\['app-keepalive-page'\]/)
  assert.match(appSource, /<CoreFatalDialog[^>]*fatal=\{coreFatal\}/)
  assert.match(coreFatalSource, /import styles from '\.\/App\.module\.scss'/)
  assert.match(coreFatalSource, /styles\['core-fatal-modal'\]/)
})

test('应用壳层模块保留布局、Portal 和窄窗口合同', () => {
  assert.match(
    appShellStyles,
    /\.app-shell\s*\{[\s\S]*grid-template-columns:\s*var\(--sidebar-width\) minmax\(0, 1fr\);/,
  )
  assert.match(
    appShellStyles,
    /\.app-help-dropdown:global\(\.ant-dropdown\)[^{]*\{[^}]*z-index:\s*3400\s*!important;/,
  )
  assert.match(
    appShellStyles,
    /\.app-help-dropdown:global\(\.ant-dropdown-menu\),[\s\S]*width:\s*min\(220px, calc\(100vw - 24px\)\);/,
  )
  assert.match(
    appShellStyles,
    /\.nav-item:global\(\.ant-btn\):focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\);/,
  )
  assert.match(
    appShellStyles,
    /\.icon-button:global\(\.ant-btn\):active\s*\{\s*transform:\s*translateY\(1px\);/,
  )
  assert.match(appShellStyles, /@media \(width <= 760px\)/)
  assert.match(windowControlsStyles, /\.window-control:global\(\.ant-btn\):focus-visible/)
  assert.match(appStyles, /\.app-keepalive-page\.is-hidden/)
  assert.match(appStyles, /\.core-fatal-modal :global\(\.ant-modal-content\)/)
  assert.doesNotMatch(appShellStyles, /stylelint-disable termous\/no-unscoped-global/)
  assert.doesNotMatch(windowControlsStyles, /stylelint-disable termous\/no-unscoped-global/)
  assert.doesNotMatch(appStyles, /stylelint-disable termous\/no-unscoped-global/)
})
