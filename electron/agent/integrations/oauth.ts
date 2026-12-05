import type { AuthProvider } from '@earendil-works/pi-mcp'
import { adaptOAuthProvider, authorizeMcp, McpOAuthProvider, OAuthCallbackServer, OAuthRegistrationError, type McpOAuthState } from '@earendil-works/pi-mcp/oauth'
import type { IntegrationCorePort, IntegrationHostConfig } from '../contracts/integrations.ts'
import { integrationNetwork } from './network.ts'
import { oauthFetch, validateOAuthURL } from './oauthBoundary.ts'

interface OAuthEntry { key: string; revision: number; auth: AuthProvider; abort: AbortController }

export class IntegrationOAuth {
  private readonly entries = new Map<string, OAuthEntry>()
  private readonly core: Pick<IntegrationCorePort, 'saveOAuth'>
  private readonly fetchImplementation?: typeof fetch
  private readonly report?: (code: string) => void

  constructor(core: Pick<IntegrationCorePort, 'saveOAuth'>, fetchImplementation?: typeof fetch, report?: (code: string) => void) { this.core = core; this.fetchImplementation = fetchImplementation; this.report = report }

  provider(config: IntegrationHostConfig): AuthProvider {
    const { id, revision } = config.source
    const key = `${revision}:${JSON.stringify(config.configuration?.network)}`
    const existing = this.entries.get(id)
    if (existing?.key === key) return existing.auth
    if (existing && existing.revision > revision) throw new Error('INTEGRATION_CONFIG_CHANGED')
    this.invalidate(id)
    if (this.entries.size >= 128) throw new Error('INTEGRATION_AUTH_CAPACITY')
    const abort = new AbortController()
    const { provider, fetch } = this.create(config, 'http://127.0.0.1/', abort.signal, async () => { throw new Error('INTEGRATION_AUTH_REQUIRED') })
    const adapter = adaptOAuthProvider(provider)
    const auth: AuthProvider = {
      token: () => { abort.signal.throwIfAborted(); return adapter.token() },
      onUnauthorized: async context => {
        // 扩大 scope 必须由用户重新登录；普通调用不打开浏览器。
        if (context.response.status === 403) throw new Error('INTEGRATION_AUTH_REQUIRED')
        await adapter.onUnauthorized?.({ ...context, fetch })
      },
    }
    this.entries.set(id, { key, revision, auth, abort })
    return auth
  }

  async login(config: IntegrationHostConfig, open: (url: string) => Promise<void>, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const abort = new AbortController()
    const combined = AbortSignal.any([abort.signal, AbortSignal.timeout(5 * 60_000), ...(signal ? [signal] : [])])
    const callback = await OAuthCallbackServer.listen({ host: '127.0.0.1', port: 0, path: '/termous/oauth/callback', timeoutMs: 5 * 60_000 })
    let closing: Promise<void> | undefined
    // SDK 的回调服务只能关闭一次，取消和 finally 等待同一份清理结果。
    const closeCallback = () => closing ??= callback.close().catch(() => {
      this.report?.('INTEGRATION_OAUTH_CALLBACK_CLOSE_FAILED')
    })
    const stop = () => { void closeCallback() }
    combined.addEventListener('abort', stop, { once: true })
    let callbackResult: ReturnType<OAuthCallbackServer['waitForCallback']> | undefined
    try {
      combined.throwIfAborted()
      const { provider, fetch } = this.create(config, callback.redirectUrl, combined, async url => {
        const state = url.searchParams.get('state')
        if (!state) throw new Error('INTEGRATION_OAUTH_STATE_MISSING')
        if (url.searchParams.get('redirect_uri') !== callback.redirectUrl) throw new Error('INTEGRATION_OAUTH_ENDPOINT_INVALID')
        callbackResult = callback.waitForCallback(state)
        // 在浏览器打开期间也接管拒绝，避免取消产生未处理 rejection。
        void callbackResult.catch(() => undefined)
        await open(url.href)
      })
      const options = { serverUrl: config.source.mcp!.url!, fetch, signal: combined }
      const result = await authorizeMcp(provider, { ...options, skipRefresh: true })
      if (result === 'REDIRECT') {
        if (!callbackResult) throw new Error('INTEGRATION_OAUTH_CALLBACK_MISSING')
        const response = await callbackResult.catch((error: unknown) => {
          // 回调可能包含服务端返回的说明，只向设置页报告本地诊断码。
          throw new Error(error instanceof Error && error.message === 'OAuth callback timed out'
            ? 'INTEGRATION_OAUTH_TIMEOUT' : 'INTEGRATION_OAUTH_INCOMPLETE')
        })
        combined.throwIfAborted()
        await authorizeMcp(provider, {
          ...options,
          authorizationCode: response.code,
          authorizationRedirectUrl: callback.redirectUrl,
          iss: response.iss,
        })
      }
      return { revision: config.source.revision }
    } catch (error) {
      if (combined.reason instanceof DOMException && combined.reason.name === 'TimeoutError') {
        throw Object.assign(new Error('INTEGRATION_OAUTH_TIMEOUT'), { cause: error })
      }
      combined.throwIfAborted()
      if (error instanceof OAuthRegistrationError) throw Object.assign(new Error('INTEGRATION_OAUTH_REGISTRATION_FAILED'), { cause: error })
      if (error instanceof Error && error.message === 'Authorization server does not support dynamic client registration') {
        throw Object.assign(new Error('INTEGRATION_OAUTH_REGISTRATION_UNAVAILABLE'), { cause: error })
      }
      throw error
    } finally {
      combined.removeEventListener('abort', stop)
      abort.abort()
      await closeCallback()
    }
  }

  invalidate(source: string, throughRevision = Infinity) {
    const entry = this.entries.get(source)
    if (!entry || entry.revision > throughRevision) return
    this.entries.delete(source)
    entry.abort.abort()
  }
  close() { for (const entry of this.entries.values()) entry.abort.abort(); this.entries.clear() }

  private create(config: IntegrationHostConfig, redirectUrl: string, signal: AbortSignal, redirect: (url: URL) => Promise<void>) {
    const serverUrl = validateOAuthURL(config.source.mcp!.url!).href
    let state = config.secret.oauth as McpOAuthState | undefined
    const network = integrationNetwork(config.configuration?.network, this.fetchImplementation)
    const close = () => { void network.close().catch(() => { this.report?.('INTEGRATION_OAUTH_NETWORK_CLOSE_FAILED') }) }
    signal.addEventListener('abort', close, { once: true })
    if (signal.aborted) close()
    const fetch = oauthFetch(() => state, signal, network.fetch)
    const provider = new McpOAuthProvider({ serverUrl, redirectUrl, clientMetadata: { client_name: 'Termous', application_type: 'native' },
      store: {
        load: () => state,
        save: async next => { await this.core.saveOAuth(config.source.id, config.source.revision, next, signal); state = next },
      },
      onRedirect: async url => {
        validateOAuthURL(url)
        const discovery = state?.discovery
        if (!discovery) throw new Error('INTEGRATION_OAUTH_DISCOVERY_REQUIRED')
        const endpoint = validateOAuthURL(discovery.authorizationServerMetadata?.authorization_endpoint ?? new URL('/authorize', discovery.authorizationServerUrl))
        if (endpoint.origin !== url.origin || endpoint.pathname !== url.pathname) throw new Error('INTEGRATION_OAUTH_ENDPOINT_INVALID')
        await redirect(url)
      },
    })
    return { provider, fetch }
  }
}
