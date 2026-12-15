import { expect, test } from 'vitest'
import { displayExecutionOptions, submissionExecutionOptions } from './executionOptions'

test('展示继承原生值，但发送不回传简化的原生权限', () => {
  const settings = { model: 'native', effort: 'high', mode: 'plan', sandbox: 'custom', approval: 'custom' }
  expect(displayExecutionOptions(settings, {})).toEqual(settings)
  expect(submissionExecutionOptions(settings, {})).toEqual({})
  expect(submissionExecutionOptions(settings, { effort: 'low' })).toEqual({ effort: 'low' })
  expect(submissionExecutionOptions(settings, { mode: 'default' })).toEqual({ model: 'native', effort: 'high', mode: 'default' })
  const confirmed = { ...settings, settings_digest: 'digest' }
  expect(submissionExecutionOptions(confirmed, { mode: 'default' })).toEqual({ mode: 'default' })
  expect(submissionExecutionOptions(confirmed, { mode: 'plan', effort: 'persistent' })).toEqual({ mode: 'plan', effort: 'persistent' })
})

test('更换模型不沿用旧模型强度，空原生强度不伪造默认值', () => {
  expect(displayExecutionOptions({ model: 'old', effort: 'xhigh' }, { model: 'new' })).toMatchObject({ model: 'new', effort: undefined })
  expect(submissionExecutionOptions({ model: 'native', effort: '' }, { mode: 'plan' })).toEqual({ model: 'native', mode: 'plan', effort: undefined })
  expect(displayExecutionOptions({ model: 'new', effort: 'high' }, { effort: 'low' })).toMatchObject({ model: 'new', effort: 'low' })
})
