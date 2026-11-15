import { useMemo, useState } from 'react'
import { Button, Modal } from 'antd'
import { TermousUiProvider } from '#app/ui-runtime'
import { AgentPage } from '#pages/agent'
import { createDetachedFixture } from './detachedFixture.ts'
import { modelFixture, providerFixture } from './detachedFixtureData.ts'
import { enableDetachedConversationFixture } from './detachedConversationFixture.ts'

export function DetachedPreview() {
  const fixture = useMemo(() => {
    const params = new URLSearchParams(location.search)
    const run = params.get('run')
    const delay = Number(params.get('previewDelay') ?? 0)
    const result = createDetachedFixture(params.get('readiness') ?? 'ready', run === 'queued' || run === 'running' ? run : undefined,
      params.get('history') === 'long', params.has('navigation'), Number.isFinite(delay) ? Math.max(0, Math.min(5000, delay)) : 0,
      params.get('navigation') === 'short' ? 3 : 160)
    if (params.has('folding')) enableDetachedConversationFixture(result.gateway, count => { document.documentElement.dataset.fixtureProcessReads = String(count) })
    const modelState = params.get('modelState')
    if (modelState === 'removed' || modelState === 'configuration_missing' || modelState === 'provider_disabled'
      || modelState === 'catalog_stale' || modelState === 'missing') {
      const readReadiness = result.setup.readiness
      result.setup.readiness = async () => {
        const readiness = await readReadiness()
        return { ...readiness, settings: { ...readiness.settings, default_model_id: 'model-two' } }
      }
      const selected = { ...modelFixture(), remote_model_id: 'glm-5.3-flash', display_name: '日常问答模型',
        ...(modelState === 'removed' ? { removed_at: '2026-11-14T00:00:00Z' } : {}),
        ...(modelState === 'missing' ? { availability: 'missing' as const } : {}),
      }
      const alternatives = ['gpt-5.4', 'gpt-5.4-mini', 'deepseek-flash'].map((name, index) => ({
        ...modelFixture(index === 0 ? 'model-two' : `alternative-${index}`), provider_id: 'provider-two', remote_model_id: name,
      }))
      result.setup.models = async () => ({ items: [...(modelState === 'configuration_missing' ? [] : [selected]), ...alternatives] })
      result.setup.modelProviders = async () => ({ items: [
        { ...providerFixture(), name: '日常模型服务', enabled: modelState !== 'provider_disabled',
          refresh_status: modelState === 'catalog_stale' ? 'stale' as const : 'ready' as const },
        { ...providerFixture(), id: 'provider-two', name: '工作模型服务' },
      ] })
    }
    return result
  }, [])
  const [theme, setTheme] = useState<'light' | 'dark'>('dark')
  const [language, setLanguage] = useState<'zh-CN' | 'en-US'>('zh-CN')
  const [active, setActive] = useState(true)
  const [confirm, setConfirm] = useState<{ resolve: (accepted: boolean) => void }>()
  return <TermousUiProvider theme={theme} language={language}>
    <div style={{ height: '100dvh', display: 'grid', gridTemplateRows: '42px minmax(0, 1fr)', background: 'var(--app-bg)' }}>
      <nav style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '0 12px' }}>
        <strong style={{ color: 'var(--text-primary)', marginRight: 'auto' }}>TERMOUS · 合成数据验收</strong>
        <Button size="small" onClick={() => setActive(value => !value)}>切换页面</Button>
        <Button size="small" onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')}>主题</Button>
        <Button size="small" onClick={() => setLanguage(value => value === 'zh-CN' ? 'en-US' : 'zh-CN')}>语言</Button>
      </nav>
      <div style={{ position: 'relative', minHeight: 0, padding: 12 }}>
        <div style={{ height: '100%', display: active ? 'block' : 'none' }} inert={!active}>
          <AgentPage gateway={fixture.gateway} integrationsGateway={fixture.integrations} setupGateway={fixture.setup} enabled active={active} sshResourcesReady
            appearance={{ theme, language }} onOpenSettings={() => setActive(false)}
            onReturnToPage={() => active ? Promise.resolve(true) : new Promise<boolean>(resolve => setConfirm({ resolve }))} />
        </div>
        {!active && <p style={{ color: 'var(--text-primary)' }}>模拟主页面：有未保存的修改</p>}
      </div>
    </div>
    <Modal open={!!confirm} title="离开未保存的页面？" onOk={() => { confirm?.resolve(true); setActive(true); setConfirm(undefined) }}
      onCancel={() => { confirm?.resolve(false); setConfirm(undefined) }} okText="放弃并返回" cancelText="继续编辑" />
  </TermousUiProvider>
}
