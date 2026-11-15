import 'i18next'

declare module 'i18next' {
  interface CustomTypeOptions {
    // 当前使用动态键与可选参数的窄翻译接口，保留 v26 类型语义；不引入资源类型重构。
    strictInterpolationChecks: false
    returnEmptyString: true
  }
}
