import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compileShortcutIndex,
  createShortcutChord,
  findShortcutConflicts,
  formatShortcutChord,
  getShortcutReservation,
  MAX_SHORTCUT_BINDINGS,
  normalizeShortcutPlatform,
  resolveEffectiveShortcutBindings,
  setShortcutBindingOverride,
  SHORTCUT_ACTIONS,
  shortcutChordSignature,
  shortcutScopesOverlap,
  validateShortcutBindings,
} from '#entities/shortcuts'

test('动作注册表稳定包含已批准的动作、作用域和默认键位', () => {
  assert.deepEqual(
    SHORTCUT_ACTIONS.map((action) => [
      action.id,
      action.scope,
      action.defaultBindings.map((chord) => shortcutChordSignature(chord)),
    ]),
    [
      ['app.host_launcher.open', 'app.global', ['control+shift|KeyH']],
      ['app.search.open', 'app.global', ['primary+shift|KeyF']],
      ['terminal.copy_selection', 'terminal.selection', ['primary|KeyC', 'primary+shift|KeyC']],
      ['terminal.paste', 'terminal.writable', ['primary|KeyV', 'primary+shift|KeyV']],
      ['terminal.completion.trigger', 'terminal.writable', ['control|KeyJ']],
      ['terminal.completion.previous', 'terminal.completion.visible', ['|ArrowUp']],
      ['terminal.completion.next', 'terminal.completion.visible', ['|ArrowDown']],
      ['terminal.completion.accept', 'terminal.completion.visible', ['|Tab']],
      ['terminal.completion.execute', 'terminal.completion.visible', ['control|Enter']],
      ['terminal.ai_completion.open', 'terminal.active', ['primary+shift|KeyA']],
      ['terminal.search.open', 'terminal.active', []],
      ['terminal.select_all', 'terminal.active', []],
      ['terminal.session.reconnect', 'terminal.disconnected', []],
      ['files.copy', 'files.list', ['primary|KeyC']],
      ['files.cut', 'files.list', ['primary|KeyX']],
      ['files.copy_to_system', 'files.list', ['primary+shift|KeyC']],
      ['files.paste', 'files.list', ['primary|KeyV']],
      ['files.select_all', 'files.list', ['primary|KeyA']],
      ['files.open_focused', 'files.list', ['|Enter']],
      ['files.rename_focused', 'files.standalone', ['|F2']],
      ['files.delete_selection', 'files.list', ['|Delete']],
      ['files.editor.save', 'files.editor', ['primary|KeyS']],
      ['notes.editor.save', 'notes.editor', ['primary|KeyS']],
      ['workflow.preview.refresh', 'workflow.preview', ['control|KeyR']],
    ],
  )
  assert.ok(SHORTCUT_ACTIONS.every((action) => (
    action.defaultBindings.length <= MAX_SHORTCUT_BINDINGS
    && action.customizable
    && action.conflictDomains.length > 0
  )))
  assert.equal(
    SHORTCUT_ACTIONS.find((action) => action.id === 'terminal.completion.next')?.allowRepeat,
    true,
  )
})

test('全局搜索默认键为已有的同平台自定义绑定让位', () => {
  for (const [platform, modifier, label] of [
    ['win32', 'control', 'Ctrl+Shift+F'],
    ['darwin', 'meta', '⇧⌘F'],
  ] as const) {
    const binding = createShortcutChord('KeyF', 'F', [modifier, 'shift'])
    const existing = setShortcutBindingOverride({}, 'terminal.search.open', [binding])
    const defaultSearch = resolveEffectiveShortcutBindings({}, platform).find(entry => entry.actionId === 'app.search.open')
    assert.equal(formatShortcutChord(defaultSearch!.bindings[0], platform), label)
    const active = resolveEffectiveShortcutBindings(existing, platform)
    assert.deepEqual(active.find(entry => entry.actionId === 'app.search.open')?.bindings, [])
    assert.deepEqual(active.find(entry => entry.actionId === 'terminal.search.open')?.bindings, [binding])
    assert.deepEqual(findShortcutConflicts(existing, platform), [])
  }
})

test('工作流刷新默认键为已配置的全局绑定让位，保留按钮的键盘激活', () => {
  const refresh = 'workflow.preview.refresh'
  const existing = setShortcutBindingOverride({}, 'app.host_launcher.open', [createShortcutChord('KeyR', 'r', ['control'])])
  assert.deepEqual(resolveEffectiveShortcutBindings(existing, 'win32').find(entry => entry.actionId === refresh)?.bindings, [])
  assert.deepEqual(findShortcutConflicts(existing, 'win32'), [])
  assert.equal(getShortcutReservation(refresh, createShortcutChord('Space', ' '), 'win32')?.id, 'aria_navigation')
  assert.equal(getShortcutReservation(refresh, createShortcutChord('NumpadEnter', 'Enter'), 'win32')?.id, 'aria_navigation')
})

test('Primary 按平台映射并使用对应平台格式', () => {
  const copy = createShortcutChord('KeyC', 'c', ['primary'])
  assert.equal(formatShortcutChord(copy, 'win32'), 'Ctrl+C')
  assert.equal(formatShortcutChord(copy, 'linux'), 'Ctrl+C')
  assert.equal(formatShortcutChord(copy, 'darwin'), '⌘C')
  assert.equal(
    formatShortcutChord(
      createShortcutChord('KeyH', 'H', ['control', 'shift']),
      'darwin',
    ),
    '⌃⇧H',
  )
  assert.equal(normalizeShortcutPlatform('MacIntel'), 'darwin')
  assert.equal(normalizeShortcutPlatform('Windows'), 'win32')
})

test('冲突域只把可能同时激活的作用域视为重叠', () => {
  assert.equal(shortcutScopesOverlap('app.global', 'files.editor'), true)
  assert.equal(shortcutScopesOverlap('app.global', 'notes.editor'), true)
  assert.equal(shortcutScopesOverlap('files.editor', 'notes.editor'), false)
  assert.equal(shortcutScopesOverlap('terminal.selection', 'terminal.disconnected'), true)
  assert.equal(shortcutScopesOverlap('terminal.completion.visible', 'terminal.active'), true)
  assert.equal(shortcutScopesOverlap('terminal.completion.visible', 'terminal.selection'), true)
  assert.equal(shortcutScopesOverlap('terminal.writable', 'terminal.disconnected'), false)
  assert.equal(shortcutScopesOverlap('files.standalone', 'files.list'), true)
  assert.equal(shortcutScopesOverlap('files.editor', 'files.list'), false)
  assert.equal(shortcutScopesOverlap('terminal.active', 'files.list'), false)
  assert.deepEqual(findShortcutConflicts({}, 'win32'), [])

  const pasteChord = createShortcutChord('KeyV', 'v', ['primary'])
  const terminalOverride = setShortcutBindingOverride(
    {},
    'terminal.search.open',
    [pasteChord],
  )
  assert.deepEqual(
    findShortcutConflicts(terminalOverride, 'win32').map((conflict) => [
      conflict.firstActionId,
      conflict.secondActionId,
    ]),
    [['terminal.paste', 'terminal.search.open']],
  )

  const editorOverride = setShortcutBindingOverride(
    {},
    'files.editor.save',
    [createShortcutChord('KeyA', 'a', ['primary'])],
  )
  assert.deepEqual(findShortcutConflicts(editorOverride, 'win32'), [])
})

test('稀疏覆盖区分继承默认、显式解绑和恢复默认', () => {
  const hostDefault = createShortcutChord('KeyH', 'H', ['control', 'shift'])
  assert.deepEqual(
    setShortcutBindingOverride({}, 'app.host_launcher.open', [hostDefault]),
    {},
  )

  const disabled = setShortcutBindingOverride({}, 'app.host_launcher.open', [])
  const effective = resolveEffectiveShortcutBindings(disabled)
    .find((entry) => entry.actionId === 'app.host_launcher.open')
  assert.equal(effective?.source, 'override')
  assert.deepEqual(effective?.bindings, [])

  const index = compileShortcutIndex(disabled, 'win32')
  assert.equal(index.byChord.has('control+shift|KeyH'), false)
})

test('补全执行不能绑定到日常输入和编辑键，已自定义的填入组合优先', () => {
  const action = 'terminal.completion.execute'
  for (const chord of [
    createShortcutChord('KeyA', 'a'),
    createShortcutChord('KeyA', 'A', ['shift']),
    createShortcutChord('Space', ' '),
    createShortcutChord('Backspace', 'Backspace'),
  ]) {
    assert.equal(getShortcutReservation(action, chord, 'win32')?.id, 'terminal_execution')
  }
  assert.equal(getShortcutReservation(action, createShortcutChord('F6', 'F6'), 'win32'), null)
  const custom = setShortcutBindingOverride({}, 'terminal.completion.accept', [
    createShortcutChord('Enter', 'Enter', ['control']),
  ])
  const index = compileShortcutIndex(custom, 'win32')
  assert.deepEqual(index.byChord.get('control|Enter')?.map(entry => entry.actionId), ['terminal.completion.accept'])
})

test('保留键覆盖固定入口与各上下文原生交互，同时放行批准默认键', () => {
  const tab = createShortcutChord('Tab', 'Tab')
  assert.equal(getShortcutReservation('app.host_launcher.open', tab, 'win32')?.id, 'focus_traversal')
  assert.equal(getShortcutReservation('terminal.completion.accept', tab, 'win32'), null)
  assert.equal(
    getShortcutReservation('terminal.completion.accept', createShortcutChord('Tab', 'Tab', ['shift']), 'win32')?.id,
    'focus_traversal',
  )
  assert.equal(
    getShortcutReservation(
      'app.host_launcher.open',
      createShortcutChord('KeyF', 'F', ['control', 'alt', 'shift']),
      'win32',
    )?.id,
    'diagnostics',
  )
  assert.equal(
    getShortcutReservation(
      'terminal.search.open',
      createShortcutChord('Enter', 'Enter'),
      'win32',
    )?.id,
    'terminal_search',
  )
  assert.equal(
    getShortcutReservation(
      'terminal.paste',
      createShortcutChord('KeyC', 'c', ['control']),
      'win32',
    )?.id,
    'terminal_interrupt',
  )
  assert.equal(
    getShortcutReservation(
      'app.host_launcher.open',
      createShortcutChord('KeyC', 'c', ['control']),
      'win32',
    )?.id,
    'terminal_interrupt',
  )
  assert.equal(
    getShortcutReservation(
      'files.select_all',
      createShortcutChord('Space', ' '),
      'win32',
    )?.id,
    'file_selection',
  )
  assert.equal(
    getShortcutReservation(
      'files.editor.save',
      createShortcutChord('KeyF', 'f', ['primary']),
      'win32',
    )?.id,
    'code_editor',
  )
  assert.equal(
    getShortcutReservation(
      'app.host_launcher.open',
      createShortcutChord('KeyF', 'f', ['primary']),
      'win32',
    )?.id,
    'code_editor',
  )

  assert.equal(
    getShortcutReservation(
      'terminal.completion.previous',
      createShortcutChord('ArrowUp', 'ArrowUp'),
      'win32',
    ),
    null,
  )
  assert.equal(
    getShortcutReservation(
      'files.open_focused',
      createShortcutChord('Enter', 'Enter'),
      'win32',
    ),
    null,
  )
  assert.equal(
    getShortcutReservation(
      'files.editor.save',
      createShortcutChord('KeyS', 's', ['primary']),
      'win32',
    ),
    null,
  )
})

test('运行索引忽略外部写入的保留键覆盖', () => {
  const overrides = setShortcutBindingOverride(
    {},
    'terminal.search.open',
    [createShortcutChord('KeyC', 'c', ['primary'])],
  )
  const index = compileShortcutIndex(overrides, 'win32')
  assert.deepEqual(
    index.byChord.get('control|KeyC')?.map((entry) => entry.actionId),
    ['terminal.copy_selection', 'files.copy'],
  )
})

test('文件复制键与终端按焦点共存，升级保留同作用域的自定义键', () => {
  for (const platform of ['win32', 'linux', 'darwin'] as const) {
    const existing = setShortcutBindingOverride({}, 'files.rename_focused', [createShortcutChord('KeyX', 'x', ['primary'])])
    const actions = resolveEffectiveShortcutBindings(existing, platform)
    assert.deepEqual(actions.find(item => item.actionId === 'files.cut')?.bindings, [])
    assert.deepEqual(findShortcutConflicts(existing, platform), [])
    const index = compileShortcutIndex({}, platform)
    const signature = shortcutChordSignature(createShortcutChord('KeyC', 'C', ['primary', 'shift']), platform)
    assert.deepEqual(index.byChord.get(signature)?.map(item => item.actionId),
      ['terminal.copy_selection', 'files.copy_to_system'])
  }
})

test('绑定验证拒绝超过两个、平台等价重复和保留键', () => {
  const issues = validateShortcutBindings(
    'terminal.search.open',
    [
      createShortcutChord('KeyQ', 'q', ['primary']),
      createShortcutChord('KeyQ', 'q', ['control']),
      createShortcutChord('Escape', 'Escape'),
    ],
    'win32',
  )
  assert.deepEqual(issues.map((issue) => issue.code), [
    'too_many_bindings',
    'duplicate_binding',
    'reserved_binding',
  ])
})
