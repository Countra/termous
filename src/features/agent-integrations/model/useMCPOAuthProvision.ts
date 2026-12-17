import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getTermousBridge } from '#shared/bridge'
import type { AgentIntegrationSource, AgentIntegrationsGateway } from '#entities/agent-integrations'
import { IntegrationOperationError, invokeIntegration, verifyMCPConnection } from './nativeOperation'
import { integrationFailure } from './errors'
import { httpMCPAuth } from './mcpAuthentication'

export type MCPOAuthIntent = 'enable' | 'reauthorize' | 'test'
type Phase = 'authorizing' | 'verifying' | 'enabling' | 'syncing'
type ActiveRequest = { execution: AbortController; lifetime: AbortController; enabling?: boolean }
type ExpectedSource = { revision: number; transition?: 'authorization' | 'enable'; authorizationConfirmed?: boolean }

class OAuthConfigurationChanged extends Error {}

export function useMCPOAuthProvision(source: AgentIntegrationSource, gateway: AgentIntegrationsGateway, intent: MCPOAuthIntent,
  requireAuthorization: boolean, onChanged: () => void) {
  const { t } = useTranslation()
  const native = getTermousBridge()?.agentIntegrations
  const [current, setCurrent] = useState(source)
  const [authorizationRequired, setAuthorizationRequired] = useState(requireAuthorization || intent === 'reauthorize')
  const [phase, setPhase] = useState<Phase>()
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [sync, setSync] = useState<'current' | 'unknown' | 'changed'>('current')
  const pending = useRef<ActiveRequest | null>(null)
  const expected = useRef<ExpectedSource>({ revision: source.revision })
  const willEnable = intent === 'enable' || intent === 'reauthorize' && source.enabled
  const willVerify = willEnable || intent === 'test'
  const needsAuthorization = authorizationRequired || current.auth_state !== 'authorized'

  useEffect(() => () => {
    const request = pending.current
    pending.current = null
    request?.lifetime.abort()
  }, [])

  const readSource = async (signal: AbortSignal) => {
    const latest = (await gateway.sources(signal)).find(value => value.id === source.id)
    signal.throwIfAborted()
    if (!latest || !sameOAuthConfiguration(source, latest)) throw new OAuthConfigurationChanged()
    const { revision, transition } = expected.current
    let enableConfirmed = false
    if (latest.revision !== revision) {
      // 取消授权或丢失启用回执时，只接受同一配置中本次操作预期产生的下一代状态。
      const authorizationStarted = transition === 'authorization' && !latest.enabled
      enableConfirmed = transition === 'enable' && latest.enabled && latest.auth_state === 'authorized'
      if (latest.revision !== revision + 1 || !authorizationStarted && !enableConfirmed) throw new OAuthConfigurationChanged()
      expected.current = { revision: latest.revision }
    }
    setCurrent(latest)
    setSync('current')
    const completed = enableConfirmed || (!willVerify && expected.current.authorizationConfirmed && latest.auth_state === 'authorized')
    if (completed) { setError(''); setDone(true) }
    return { latest, completed }
  }

  const reconcile = async (request: ActiveRequest) => {
    if (pending.current !== request) return
    setPhase('syncing')
    try {
      await readSource(AbortSignal.any([request.lifetime.signal, AbortSignal.timeout(15_000)]))
    } catch (cause) {
      if (pending.current !== request) return
      if (cause instanceof OAuthConfigurationChanged) {
        setSync('changed')
        setError(t('mcpPreparation.configChanged'))
      } else {
        setSync('unknown')
        setError(t('extensions.authentication.statusUnavailable'))
      }
    }
  }

  const run = async (refreshOnly = false) => {
    if (pending.current || !native || done || sync === 'changed') return
    const request: ActiveRequest = { execution: new AbortController(), lifetime: new AbortController() }
    const signal = AbortSignal.any([request.execution.signal, request.lifetime.signal])
    pending.current = request
    setPhase('syncing')
    setError('')
    try {
      if (refreshOnly) {
        await reconcile(request)
        return
      }
      const initial = await readSource(AbortSignal.any([signal, AbortSignal.timeout(15_000)]))
      if (initial.completed) return
      let active = initial.latest
      if (authorizationRequired || active.auth_state !== 'authorized') {
        if (intent === 'test' || !needsAuthorization) {
          // 验证按下后才发现授权失效时，先让用户看到新的授权操作。
          setError(t('extensions.loginRequired'))
          return
        }
        setPhase('authorizing')
        expected.current = { revision: active.revision, transition: 'authorization' }
        const result = await invokeIntegration(native, active, 'login', signal)
        signal.throwIfAborted()
        if (!('revision' in result) || result.revision !== active.revision + 1) throw new OAuthConfigurationChanged()
        expected.current = { revision: result.revision, authorizationConfirmed: true }
        setAuthorizationRequired(false)
        active = (await readSource(AbortSignal.any([signal, AbortSignal.timeout(15_000)]))).latest
        if (active.auth_state !== 'authorized') {
          setError(t('extensions.authentication.authorizationIncomplete'))
          return
        }
      }
      if (willVerify) {
        setPhase('verifying')
        await verifyMCPConnection(native, active, gateway, signal)
        signal.throwIfAborted()
        if (willEnable && !active.enabled) {
          request.enabling = true
          expected.current = { revision: active.revision, transition: 'enable' }
          setPhase('enabling')
          const enabled = await gateway.enabled(active, true, signal)
          signal.throwIfAborted()
          if (!enabled.enabled || enabled.id !== active.id || enabled.revision !== active.revision + 1) {
            throw new Error(t('extensions.authentication.statusUnavailable'))
          }
          expected.current = { revision: enabled.revision }
          setCurrent(enabled)
        }
      }
      signal.throwIfAborted()
      setDone(true)
    } catch (cause) {
      if (pending.current !== request) return
      if (cause instanceof OAuthConfigurationChanged) {
        setSync('changed')
        setError(t('mcpPreparation.configChanged'))
        return
      }
      if (cause instanceof IntegrationOperationError && cause.diagnostic.code === 'INTEGRATION_AUTH_REQUIRED') setAuthorizationRequired(true)
      if (signal.aborted) {
        if (cause !== signal.reason) setError(t('extensions.cancelFailed'))
      } else {
        setError(integrationFailure(cause, t))
      }
      await reconcile(request)
    } finally {
      if (pending.current === request) {
        pending.current = null
        setPhase(undefined)
        onChanged()
      }
    }
  }

  const cancel = () => {
    if (!pending.current || pending.current.enabling || pending.current.execution.signal.aborted) return
    setPhase('syncing')
    pending.current.execution.abort()
  }

  return { current, phase, done, error, sync, willEnable, needsAuthorization, available: Boolean(native), run, cancel }
}

function sameOAuthConfiguration(original: AgentIntegrationSource, latest: AgentIntegrationSource) {
  return latest.kind === 'mcp'
    && httpMCPAuth(latest.mcp) === 'oauth'
    && original.mcp?.url === latest.mcp?.url
    && original.mcp?.mode === latest.mcp?.mode
    && original.mcp?.header_keys?.join('\0') === latest.mcp?.header_keys?.join('\0')
    && original.name === latest.name
    && original.secret_revision === latest.secret_revision
}
