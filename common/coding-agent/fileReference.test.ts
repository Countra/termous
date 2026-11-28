import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveCodingAgentFileReference } from './fileReference.ts'

test('解析本机文件链接并移除 Codex 位置后缀', () => {
  const cases = [
    ['C:/work/源%20代码.ts:12:3-19:6', undefined, 'C:\\work\\源 代码.ts'],
    ['file:///C:/work/readme.md#L12C3-L21C8', undefined, 'C:\\work\\readme.md'],
    ['/C:/work/main.go:7', undefined, 'C:\\work\\main.go'],
    ['src/main.go#L7', 'C:\\work\\', 'C:\\work\\src\\main.go'],
    ['file://localhost/work/a%23b.txt#L1', undefined, '/work/a#b.txt'],
    ['/work/source%3A12#L5', undefined, '/work/source:12'],
    ['./src/file.ts:2', '/work', '/work/./src/file.ts'],
    ['README.md:5', '/work', '/work/README.md'],
    ['../src/file.ts:2', '/work/current', '/work/current/../src/file.ts'],
  ] as const
  for (const [href, directory, expected] of cases) assert.equal(resolveCodingAgentFileReference(href, directory), expected, href)
})

test('网页地址、远程文件、设备路径及缺少工作目录的相对引用不产生本地动作', () => {
  for (const href of ['https://example.test/a.ts', 'javascript:alert(1)', '#heading', 'file://other.test/work/a.txt', '//host/share/a.md',
    '\\\\?\\C:\\work\\a.md', 'C:/work/CON.txt', 'C:/work/a.txt:stream', 'file:///%2fhost/share/a.md',
    '/work/a.txt?download=true', 'file:///work/%00name.txt', '~/work/main.go', 'file:///work/a.txt#heading']) {
    assert.equal(resolveCodingAgentFileReference(href, '/work'), undefined, href)
  }
  assert.equal(resolveCodingAgentFileReference('src/main.go'), undefined)
})
