import assert from 'node:assert/strict'
import test from 'node:test'
import { checkSandboxPreloadSource } from './check-preload-bundles.mjs'

test('沙箱产物允许原生 Electron、Web API 和显式打包的局部实现', () => {
  for (const source of [
    "const { ipcRenderer } = require('electron'); ipcRenderer.on('x', () => queueMicrotask(() => {}))",
    "const a = require('electron/renderer'); const b = new TextEncoder().encode('x')",
    "function encode(Buffer) { return Buffer.from('x') }; encode({ from: x => x })",
    "const Buffer = { from: x => x }; const values = { Buffer }; values.Buffer.from('x')",
    "const values = { Buffer: '普通属性名', setImmediate() {} }; console.log(values.Buffer)",
    "console.log(\"require('node:fs') Buffer.from(x)\")",
  ]) assert.doesNotThrow(() => checkSandboxPreloadSource(source))
})

test('沙箱产物拒绝共享 chunk、原生 Node 加载和隐式全局', () => {
  for (const source of [
    "require('./common.cjs')", "require('node:url')", "require(name)", "import('./x.cjs')",
    "import { x } from './x.js'", "Buffer.from('x')", 'setImmediate(() => {})',
    'clearImmediate(1)', 'const values = { Buffer }', "globalThis.Buffer.from('x')", "global['Buffer'].from('x')",
  ]) assert.throws(() => checkSandboxPreloadSource(source), /沙箱入口/)
})
