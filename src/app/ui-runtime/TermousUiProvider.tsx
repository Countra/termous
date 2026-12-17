import { useEffect, useMemo, type ReactNode } from 'react'
import { App as AntdApp, ConfigProvider } from 'antd'
import type { CollapseProps } from 'antd'
import enUS from 'antd/locale/en_US'
import zhCN from 'antd/locale/zh_CN'
import 'antd/dist/reset.css'
import { i18n, type Language } from '#shared/i18n'
import { createAntdTheme, type ThemeMode } from '#shared/theme'
import { DisclosureIcon, termousNotificationClassNames, termousPopconfirmProps, termousPopupProps } from '#shared/ui'
import styles from './TermousUiProvider.module.scss'

interface TermousUiProviderProps {
  children: ReactNode
  language: Language
  theme: ThemeMode
}

// 配置引用决定通知接口的身份；普通重绘不能重建接口并复活已关闭的消息。
const notificationConfig = {
  classNames: termousNotificationClassNames,
  placement: 'topRight',
  duration: 3,
  maxCount: 3,
  showProgress: true,
  pauseOnHover: true,
} as const

const collapseConfig: Pick<CollapseProps, 'expandIcon'> = {
  expandIcon: ({ isActive }) => <DisclosureIcon expanded={!!isActive} />,
}

const modalConfig = { classNames: { container: styles['overlay-panel'] } }
const drawerConfig = {
  classNames: { section: styles['overlay-panel'] },
  styles: { wrapper: { boxShadow: 'var(--shadow-soft)' } },
}

const popupRootClass = termousPopupProps.classNames.root
const dropdownConfig = { classNames: { root: popupRootClass } }
const nestedPopupConfig = { classNames: { popup: { root: popupRootClass } } }

export function TermousUiProvider({ children, language, theme }: TermousUiProviderProps) {
  const antdTheme = useMemo(() => createAntdTheme(theme), [theme])
  const antdLocale = language === 'zh-CN' ? zhCN : enUS

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    void i18n.changeLanguage(language)
  }, [language])

  return (
    <ConfigProvider
      locale={antdLocale}
      theme={antdTheme}
      button={{ autoInsertSpace: false }}
      collapse={collapseConfig}
      modal={modalConfig}
      drawer={drawerConfig}
      dropdown={dropdownConfig}
      menu={nestedPopupConfig}
      popconfirm={termousPopconfirmProps}
      popover={termousPopupProps}
      select={nestedPopupConfig}
      tooltip={termousPopupProps}
    >
      <AntdApp
        className="termous-antd-root"
        notification={notificationConfig}
      >
        {children}
      </AntdApp>
    </ConfigProvider>
  )
}
