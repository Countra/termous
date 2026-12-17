import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compileShortcutIndex,
  createShortcutChord,
  matchShortcutAction,
  normalizeKeyboardEventToChord,
  setShortcutBindingOverride,
} from '#entities/shortcuts'
import type { ShortcutKeyboardEventLike } from '#entities/shortcuts'

function keyboardEvent(
  code: string,
  key: string,
  values: Partial<ShortcutKeyboardEventLike> = {},
): ShortcutKeyboardEventLike {
  return { type: 'keydown', code, key, ...values }
}

test('键盘事件规范化为物理 code 与有序修饰键，并可抽象 Primary', () => {
  assert.deepEqual(
    normalizeKeyboardEventToChord(
      keyboardEvent('KeyC', 'C', { ctrlKey: true, shiftKey: true }),
    ),
    createShortcutChord('KeyC', 'C', ['control', 'shift']),
  )
  assert.deepEqual(
    normalizeKeyboardEventToChord(
      keyboardEvent('KeyC', 'c', { metaKey: true }),
      { platform: 'darwin', mapPrimaryModifier: true },
    ),
    createShortcutChord('KeyC', 'c', ['primary']),
  )
})

test('IME、AltGraph、已处理和无效键盘事件不会生成 chord', () => {
  const invalidEvents: ShortcutKeyboardEventLike[] = [
    keyboardEvent('KeyA', 'a', { isComposing: true }),
    keyboardEvent('KeyA', 'a', { keyCode: 229 }),
    keyboardEvent('KeyA', 'Dead'),
    keyboardEvent('Unidentified', 'Unidentified'),
    keyboardEvent('ControlLeft', 'Control', { ctrlKey: true }),
    keyboardEvent('KeyA', 'a', { defaultPrevented: true }),
    keyboardEvent('KeyA', 'a', { type: 'keyup' }),
    keyboardEvent('KeyQ', '@', {
      ctrlKey: true,
      altKey: true,
      getModifierState: (key) => key === 'AltGraph',
    }),
  ]
  for (const event of invalidEvents) {
    assert.equal(normalizeKeyboardEventToChord(event), null)
  }
})

test('预编译索引同步匹配活动作用域，并让补全瞬态优先', () => {
  const index = compileShortcutIndex({}, 'win32')
  assert.equal(
    matchShortcutAction(
      index,
      keyboardEvent('KeyH', 'H', { ctrlKey: true, shiftKey: true }),
      [],
    ),
    'app.host_launcher.open',
  )
  assert.equal(
    matchShortcutAction(
      index,
      keyboardEvent('Tab', 'Tab'),
      ['terminal.completion.visible', 'terminal.active'],
    ),
    'terminal.completion.accept',
  )
  const terminalScopes = ['terminal.completion.visible', 'terminal.active'] as const
  assert.equal(matchShortcutAction(index, keyboardEvent('Enter', 'Enter'), terminalScopes), null)
  assert.equal(matchShortcutAction(index, keyboardEvent('Tab', 'Tab', { shiftKey: true }), terminalScopes), null)
  assert.equal(matchShortcutAction(index, keyboardEvent('Tab', 'Tab'), ['terminal.active']), null)
  assert.equal(
    matchShortcutAction(index, keyboardEvent('Enter', 'Enter'), ['files.list']),
    'files.open_focused',
  )
  assert.equal(
    matchShortcutAction(
      index,
      keyboardEvent('Tab', 'Tab', { isComposing: true }),
      ['terminal.completion.visible'],
    ),
    null,
  )

  const conflicting = setShortcutBindingOverride(
    setShortcutBindingOverride({}, 'terminal.completion.accept', [createShortcutChord('F6', 'F6')]),
    'terminal.search.open',
    [createShortcutChord('F6', 'F6')],
  )
  const conflictIndex = compileShortcutIndex(conflicting, 'win32')
  assert.equal(
    matchShortcutAction(
      conflictIndex,
      keyboardEvent('F6', 'F6'),
      ['terminal.active', 'terminal.completion.visible'],
    ),
    'terminal.completion.accept',
  )
})

test('保留显式配置的回车补全绑定，默认 Tab 由自定义绑定覆盖', () => {
  const customized = setShortcutBindingOverride({}, 'terminal.completion.accept', [
    createShortcutChord('Enter', 'Enter'),
    createShortcutChord('F6', 'F6'),
  ])
  const index = compileShortcutIndex(customized, 'win32')
  const scopes = ['terminal.completion.visible'] as const
  assert.equal(matchShortcutAction(index, keyboardEvent('Enter', 'Enter'), scopes), 'terminal.completion.accept')
  assert.equal(matchShortcutAction(index, keyboardEvent('Tab', 'Tab'), scopes), null)
})
