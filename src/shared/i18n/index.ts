import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { AppLanguage } from '#common/contracts'
// 独立窗口等入口按引用编译，需显式带入同一份 i18next 类型约定。
import type {} from './i18next'
import { resources } from './resources'

export type Language = AppLanguage

const browserLanguage = navigator.language === 'zh-CN' || navigator.language.startsWith('zh') ? 'zh-CN' : 'en-US'

void i18n.use(initReactI18next).init({
  resources,
  lng: browserLanguage,
  fallbackLng: 'zh-CN',
  // i18next 27 默认回退空译文；保留现有有意留空的文案语义。
  returnEmptyString: true,
  interpolation: {
    escapeValue: false,
  },
})

export function changeLanguage(language: Language) {
  return i18n.changeLanguage(language)
}

export { i18n }
