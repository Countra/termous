import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as createProxy } from 'node:https'
import { connect, type Socket } from 'node:net'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'

const execute = promisify(execFile)
const certificate = new URL('./testdata/proxy-cert.pem', import.meta.url)
const privateKey = new URL('./testdata/proxy-key.pem', import.meta.url)

test('HTTPS 代理保持 HTTP/1.1 CONNECT、认证、流读取及取消释放', async (t) => {
  const target = createServer((request, response) => {
    response.write('first')
    if (request.url !== '/pending') response.end('second')
  })
  const protocols: Array<string | false | null> = []
  const targetProtocols: Array<string | false | null> = []
  const sockets = new Set<Socket>()
  let tunnels = 0
  let secureRequests = 0
  const tls = {
    key: await readFile(privateKey), cert: await readFile(certificate),
    // 同时提供 H2，确保升级后不会误用代理连接的默认 ALPN 策略。
    ALPNProtocols: ['h2', 'http/1.1'],
  }
  const proxy = createProxy(tls)
  const secureTarget = createProxy(tls, (_request, response) => { secureRequests++; response.end('secure-fixture') })
  const track = (socket: Socket) => {
    sockets.add(socket)
    socket.on('error', () => socket.destroy())
    socket.on('close', () => sockets.delete(socket))
  }
  proxy.on('secureConnection', (socket) => protocols.push(socket.alpnProtocol))
  secureTarget.on('secureConnection', (socket) => targetProtocols.push(socket.alpnProtocol))
  proxy.on('connection', track)
  secureTarget.on('connection', track)
  target.on('connection', track)
  try {
    target.listen(0, '127.0.0.1')
    await once(target, 'listening')
    const address = target.address()
    assert.ok(address && typeof address !== 'string')
    secureTarget.listen(0, '127.0.0.1')
    await once(secureTarget, 'listening')
    const secureAddress = secureTarget.address()
    assert.ok(secureAddress && typeof secureAddress !== 'string')
    proxy.on('connect', (request, socket, head) => {
      if (request.headers['proxy-authorization'] !== `Basic ${Buffer.from('fixture:fixture-password').toString('base64')}`) {
        socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n')
        return
      }
      tunnels++
      const upstream = connect(request.url?.endsWith(':443') ? secureAddress.port : address.port, '127.0.0.1')
      track(upstream)
      socket.on('error', () => upstream.destroy())
      socket.on('close', () => upstream.destroy())
      upstream.on('close', () => socket.destroy())
      upstream.on('connect', () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length) upstream.write(head)
        socket.pipe(upstream)
        upstream.pipe(socket)
      })
    })
    proxy.listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    const proxyAddress = proxy.address()
    assert.ok(proxyAddress && typeof proxyAddress !== 'string')
    const client = async (mode: 'stream' | 'abort' | 'auth' | 'tls' | 'untrusted' | 'hostname') => {
      // 自签测试 CA 仅注入隔离子进程；不关闭 TLS 校验、不修改产品网络配置。
      const result = await execute(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        import { integrationNetwork } from ${JSON.stringify(new URL('./network.ts', import.meta.url).href)};
        const network = integrationNetwork({ enabled: true, url: process.env.TERMOUS_PROXY_FIXTURE_URL, bypass: [] });
        const mode = process.argv[1];
        try {
          if (mode === 'auth') {
            // CONNECT 的原始错误位于 Fetch 取消包装内，不能把请求超时当成认证失败。
            await assert.rejects(network.fetch('http://outside.fixture/stream', { signal: AbortSignal.timeout(3000) }),
              error => error instanceof TypeError && error.cause?.cause?.code === 'UND_ERR_ABORTED' && error.cause.cause.message.includes('(407)'));
          } else if (mode === 'untrusted' || mode === 'hostname') {
            const url = mode === 'untrusted' ? 'http://outside.fixture/stream' : 'https://mismatch.fixture/stream';
            await assert.rejects(network.fetch(url, { signal: AbortSignal.timeout(3000) }),
              error => error instanceof TypeError && error.cause?.code ===
                (mode === 'untrusted' ? 'DEPTH_ZERO_SELF_SIGNED_CERT' : 'ERR_TLS_CERT_ALTNAME_INVALID'));
          } else {
            const controller = new AbortController();
            const response = await network.fetch((mode === 'tls' ? 'https' : 'http') + '://outside.fixture/' + (mode === 'abort' ? 'pending' : 'stream'),
              { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]) });
            if (mode === 'abort') {
              const reader = response.body.getReader();
              assert.equal(new TextDecoder().decode((await reader.read()).value), 'first');
              controller.abort();
              await assert.rejects(reader.read(), { name: 'AbortError' });
            } else assert.equal(await response.text(), mode === 'tls' ? 'secure-fixture' : 'firstsecond');
          }
        } finally { await network.close(); }
      `, mode], {
        cwd: fileURLToPath(new URL('../../../', import.meta.url)), timeout: 8000, windowsHide: true,
        env: { ...process.env, NODE_EXTRA_CA_CERTS: mode === 'untrusted' ? undefined : fileURLToPath(certificate),
          TERMOUS_PROXY_FIXTURE_URL: `https://fixture:${mode === 'auth' ? 'incorrect' : 'fixture-password'}@localhost:${proxyAddress.port}` },
      })
      assert.equal(result.stderr, '')
    }
    await t.test('流式响应通过认证隧道完整交付', () => client('stream'))
    await t.test('HTTPS 目标保留证书校验与 HTTP/1.1 协商', () => client('tls'))
    await t.test('取消未结束正文可回收网络资源', () => client('abort'))
    await t.test('代理认证失败向调用方传播', () => client('auth'))
    await t.test('未受信任的 HTTPS 代理证书被明确拒绝', () => client('untrusted'))
    await t.test('隧道内目标主机名不匹配时被明确拒绝', () => client('hostname'))
    assert.equal(tunnels, 4)
    assert.equal(secureRequests, 1)
    assert.ok(protocols.length >= 5)
    assert.ok(protocols.every(protocol => protocol === 'http/1.1'))
    assert.ok(targetProtocols.length >= 1)
    assert.ok(targetProtocols.every(protocol => protocol === 'http/1.1'))
  } finally {
    for (const socket of sockets) socket.destroy()
    target.closeAllConnections()
    proxy.closeAllConnections()
    secureTarget.closeAllConnections()
    await Promise.all([new Promise<void>(resolve => proxy.close(() => resolve())),
      new Promise<void>(resolve => secureTarget.close(() => resolve())),
      new Promise<void>(resolve => target.close(() => resolve()))])
  }
})
