import * as matchers from '@testing-library/jest-dom/matchers'
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers'
import { expect } from 'vitest'

// jest-dom 的旧 Vitest 入口仍扩展单泛型 Assertion；按 Vitest 5 的公共接口注册。
declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- 公共接口的声明合并需要继承整套 DOM 断言。
  interface Matchers<
    R extends void | Promise<void> = void | Promise<void>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 接口合并必须保留 Vitest 的接收值泛型。
    T = unknown,
  > extends TestingLibraryMatchers<unknown, R> {}
}

expect.extend(matchers)
