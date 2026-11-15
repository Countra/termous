import { act, render, screen } from '@testing-library/react'
import { I18nextProvider, useTranslation } from 'react-i18next'
import { expect, test } from 'vitest'
import { i18n } from './index'

test('动态翻译保持空译文、中文回退与插值行为', async () => {
  const localized = i18n.cloneInstance({ lng: 'en-US', forkResourceStore: true })
  await localized.changeLanguage('en-US')
  const prefix = 'dependencyFixture'
  localized.addResourceBundle('en-US', 'translation', {
    [prefix]: { empty: '', greeting: 'Hello {{name}}' },
  }, true, true)
  localized.addResourceBundle('zh-CN', 'translation', {
    [prefix]: { empty: '不应替换空串', fallback: '回退文案' },
  }, true, true)
  expect(localized.t(`${prefix}.empty`)).toBe('')
  expect(localized.t(`${prefix}.fallback`)).toBe('回退文案')
  expect(localized.t(`${prefix}.greeting`, { name: 'Termous' })).toBe('Hello Termous')
})

test('独立窗口的 Provider 实例切换语言不会修改主实例', async () => {
  const originalLanguage = i18n.language
  const localized = i18n.cloneInstance({ lng: 'en-US' })
  await localized.changeLanguage('en-US')
  function Label() {
    const { t } = useTranslation()
    return <output>{t('app.close')}</output>
  }
  render(<I18nextProvider i18n={localized}><Label /></I18nextProvider>)
  expect(screen.getByText('Close')).toBeInTheDocument()
  await act(async () => { await localized.changeLanguage('zh-CN') })
  expect(screen.getByText('关闭')).toBeInTheDocument()
  expect(i18n.language).toBe(originalLanguage)
})
