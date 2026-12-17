import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { theme as antdTheme } from 'antd'
import { describe, expect, it } from 'vitest'
import { createAntdTheme } from '#shared/theme'

const sharedStyles = readFileSync(createRequire(import.meta.url).resolve('../shared/styles/global.scss'), 'utf8')

describe('Ant Design 主题合同', () => {
  it('深浅主题保持既定算法和关键运行时颜色', () => {
    const dark = createAntdTheme('dark')
    const light = createAntdTheme('light')

    expect(dark.algorithm).toBe(antdTheme.darkAlgorithm)
    expect(light.algorithm).toBe(antdTheme.defaultAlgorithm)
    expect(dark.token).toMatchObject({
      colorBgBase: '#0f1116',
      colorPrimary: '#61a8ff',
      fontSize: 13,
    })
    expect(light.token).toMatchObject({
      colorBgBase: '#f4f5f7',
      colorPrimary: '#1f6feb',
      fontSize: 13,
    })
  })

  it.each(['dark', 'light'] as const)('%s 主题的 AntD 语义色与共享样式保持一致', mode => {
    const block = sharedStyles.match(mode === 'dark' ? /:root \{([^}]+)\}/ : /:root\[data-theme="light"\] \{([^}]+)\}/)?.[1]
    expect(block).toBeDefined()
    const variables = Object.fromEntries([...block!.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]))
    const { token, components } = createAntdTheme(mode)
    expect(components?.Modal?.boxShadow).toBe('var(--termous-modal-shadow)')
    expect(variables['termous-modal-shadow']).toMatch(/^[^,]+$/)
    expect(token).toMatchObject({
      colorPrimary: variables.accent,
      colorInfo: variables.accent,
      colorSuccess: variables.success,
      colorWarning: variables.warning,
      colorError: variables.danger,
      colorBgBase: variables['app-bg'],
      colorTextBase: variables['text-primary'],
    })
  })
})
