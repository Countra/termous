import { useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Form, Input } from 'antd'
import { ArrowLeft, ShieldCheck, ShieldEllipsis } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSettingsEditor } from '#entities/settings'
import { DisclosureIcon, EditorModeContext, SelectControl, SettingsSaveBar } from '#shared/ui'
import { parseIntegrationOAuthURL } from '#common/agent-integrations'
import type { AgentIntegrationSource, AgentIntegrationsGateway, MCPIntegrationInput } from '#entities/agent-integrations'
import { changedMCPHeaders, httpMCPAuth, serializeMCPHeaders, type MCPHeaderDraft, type MCPHTTPAuth } from '../model/mcpAuthentication'
import { MCPRequestHeaders } from './MCPRequestHeaders'
import styles from './IntegrationEditor.module.scss'

export function MCPSourceEditor({ gateway, source, onClose, onSaved }: {
  gateway: AgentIntegrationsGateway; source?: AgentIntegrationSource; onClose(): void; onSaved(source: AgentIntegrationSource): void
}) {
  const { t } = useTranslation()
  const { modal } = App.useApp()
  const [form] = Form.useForm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const savedAuth = httpMCPAuth(source?.mcp)
  const savedKeys = source?.mcp?.header_keys ?? []
  const initial = { name: source?.name ?? '', transport: source?.mcp?.transport ?? 'stdio', command: source?.mcp?.command, mode: source?.mcp?.mode ?? '',
    args: JSON.stringify(source?.mcp?.args ?? []), cwd: source?.mcp?.cwd, url: source?.mcp?.url, auth: savedAuth ?? 'none',
    requestHeaders: savedAuth === 'headers' && !savedKeys.length ? [{}] : undefined }
  const transport = Form.useWatch('transport', form) ?? initial.transport
  const auth: MCPHTTPAuth = Form.useWatch('auth', { form, preserve: true }) ?? initial.auth
  const url = Form.useWatch('url', { form, preserve: true }) ?? initial.url
  const headers: MCPHeaderDraft[] | undefined = Form.useWatch('requestHeaders', { form, preserve: true }) ?? initial.requestHeaders
  const sameHTTPBinding = (target: string | undefined, method: MCPHTTPAuth) => savedAuth === method && target === initial.url
  const reusableKeys = sameHTTPBinding(url, auth) ? savedKeys : []
  const authorized = auth === 'oauth' && sameHTTPBinding(url, auth) && source?.auth_state === 'authorized' && !changedMCPHeaders(headers, reusableKeys.length > 0)
  const pending = useRef<AbortController | null>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const headerDetails = useRef<HTMLDetailsElement>(null)
  useEffect(() => () => { pending.current?.abort() }, [])
  useEffect(() => { if (error) { feedback.current?.scrollIntoView?.({ block: 'nearest' }); feedback.current?.focus() } }, [error])
  const revealInvalidHeader = (failure: { errorFields?: { name: (string | number)[] }[] }) => {
    const field = failure.errorFields?.find(item => item.name[0] === 'requestHeaders')
    if (!field || !headerDetails.current || headerDetails.current.open) return
    headerDetails.current.open = true
    form.scrollToField(field.name, { focus: true })
  }
  const updateDirty = () => {
    const values = form.getFieldsValue(true)
    const http = values.transport === 'http'
    // 只检查当前传输使用的字段，恢复原值后不保留未保存标记。
    const keys = http ? ['name', 'transport', 'url', 'auth'] : ['name', 'transport', 'mode', 'command', 'args', 'cwd']
    const credentialsChanged = http
      ? values.auth !== 'none' && changedMCPHeaders(values.requestHeaders, sameHTTPBinding(values.url, values.auth) && savedKeys.length > 0)
      : Boolean(values.secrets?.trim())
    setDirty(credentialsChanged || Object.entries(initial).some(([key, value]) => keys.includes(key) && values[key] !== value))
  }
  const updateHeaders = (draft: MCPHeaderDraft[] | undefined) => {
    form.setFieldValue('requestHeaders', draft)
    updateDirty()
  }
  const save = async () => {
    if (pending.current) return
    const abort = new AbortController(); pending.current = abort
    setBusy(true); setError('')
    try {
      const fields = await form.validateFields()
      const args: unknown = transport === 'stdio' ? JSON.parse(fields.args || '[]') : []
      if (!Array.isArray(args) || !args.every(value => typeof value === 'string')) throw new Error(t('extensions.invalidArgs'))
      const input: MCPIntegrationInput = { name: fields.name, expected_revision: source?.revision ?? 0,
        mcp: transport === 'stdio' ? { transport, mode: fields.mode || undefined, command: fields.command, args, cwd: fields.cwd || undefined }
          : { transport, url: fields.url, auth: fields.auth || 'none' } }
      if (transport === 'stdio' && fields.secrets?.trim()) {
        const secrets: unknown = JSON.parse(fields.secrets)
        if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets) || !Object.values(secrets).every(value => typeof value === 'string')) throw new Error(t('extensions.invalidSecrets'))
        input.secret = { environment: secrets as Record<string, string> }
      }
      if (transport === 'http') {
        const draft: MCPHeaderDraft[] | undefined = form.getFieldValue('requestHeaders')
        if (fields.auth === 'none' && savedKeys.length > 0) {
          input.secret = { headers: {} }
        } else if (fields.auth !== 'none' && draft && changedMCPHeaders(draft, sameHTTPBinding(fields.url, fields.auth) && savedKeys.length > 0)) {
          input.secret = { headers: serializeMCPHeaders(draft) }
        }
      }
      const saved = await gateway.saveMCP(input, source?.id, abort.signal)
      if (!abort.signal.aborted) onSaved(saved)
    } catch (error) {
      if (abort.signal.aborted) return
      if (error instanceof Error) setError(error.message)
      else if (error && typeof error === 'object') revealInvalidHeader(error)
    }
    finally { if (pending.current === abort) pending.current = null; if (!abort.signal.aborted) setBusy(false) }
  }
  useSettingsEditor({ dirty, busy, saving: busy, invalid: false, save: () => { void save() }, reset: onClose })
  const close = () => {
    if (pending.current) return
    if (!dirty) { onClose(); return }
    modal.confirm({ title: t('settings.editor.leaveTitle'), content: t('settings.editor.leaveDescription'),
      okText: t('settings.editor.discard'), cancelText: t('extensions.cancel'), okButtonProps: { danger: true }, onOk: onClose })
  }
  return <section className={styles.editor} aria-label={t(source ? 'extensions.editMCP' : 'extensions.addMCP')} aria-busy={busy}>
    <header className={styles['editor-header']}>
      <EditorModeContext mode={source ? 'edit' : 'create'} label={t(source ? 'app.edit' : 'app.add')}
        title={<h3>{t(source ? 'extensions.editMCP' : 'extensions.addMCP')}</h3>} />
      <Button type="text" icon={<ArrowLeft size={15} />} disabled={busy} onClick={close}>{t('extensions.backToServers')}</Button>
    </header>
    <Form form={form} layout="vertical" disabled={busy} initialValues={initial} onFinish={() => void save()} onFinishFailed={revealInvalidHeader} scrollToFirstError
      onValuesChange={(changed, values) => {
        if ('transport' in changed) form.setFieldValue('secrets', undefined)
        if ('transport' in changed || 'url' in changed || 'auth' in changed) {
          const needsHeader = values.transport === 'http' && values.auth === 'headers' && !(savedKeys.length && sameHTTPBinding(values.url, values.auth))
          form.setFieldValue('requestHeaders', needsHeader ? [{}] : undefined)
        }
        updateDirty()
      }}>
      <div className={styles['form-body']}>
        {error && <div ref={feedback} tabIndex={-1} className={styles.feedback}><Alert type="error" title={error} showIcon /></div>}
        <section className={styles.group}>
          <h4>{t('extensions.editorIdentity')}</h4>
          <div className={`${styles.panel} ${styles.columns}`}>
            <Form.Item name="name" label={t('extensions.name')} rules={[{required: true, whitespace: true}]}><Input maxLength={160} autoFocus /></Form.Item>
            <Form.Item name="transport" label={t('extensions.transport')}><SelectControl options={[{value: 'stdio',label: t('extensions.localTransport')}, {value: 'http',label: t('extensions.remoteTransport')}]} /></Form.Item>
          </div>
        </section>
        <section className={styles.group}>
          <h4>{t('extensions.editorConnection')}</h4>
          <div className={styles.panel}>
            {transport === 'stdio' ? <>
              <Form.Item name="mode" label={t('mcpPreparation.mode')} extra={t('mcpPreparation.modeHint')}><SelectControl options={[{ value: '', label: t('mcpPreparation.auto') }, { value: 'managed_npm', label: t('mcpPreparation.managed') }, { value: 'external', label: t('mcpPreparation.external') }]} /></Form.Item>
              <Form.Item name="command" label={t('extensions.command')} extra={t('extensions.commandHint')} rules={[{required: true, whitespace: true}]}><Input placeholder="npx" spellCheck={false} /></Form.Item>
              <Form.Item name="args" label={t('extensions.args')}><Input.TextArea className={styles.code} autoSize={{minRows: 2,maxRows: 5}} placeholder={'["server.js"]'} spellCheck={false} /></Form.Item>
              <Form.Item name="cwd" label={t('extensions.cwd')}><Input /></Form.Item>
            </> : <>
              <Form.Item name="url" label={t('extensions.url')} dependencies={['auth']} rules={[{required: true}, {type: 'url'}, {
                validator: async (_, value?: string) => {
                  if (value && form.getFieldValue('auth') === 'oauth' && !parseIntegrationOAuthURL(value)) {
                    throw new Error(t('extensions.authentication.oauthAddress'))
                  }
                },
              }]}><Input placeholder="https://example.com/mcp" spellCheck={false} /></Form.Item>
              <Form.Item name="auth" label={t('extensions.authentication.method')}><SelectControl options={[
                { value: 'none', label: t('extensions.noAuth') },
                { value: 'headers', label: t('extensions.headerAuth') },
                { value: 'oauth', label: t('extensions.authentication.oauth') },
              ]} /></Form.Item>
              {auth === 'none' && savedKeys.length > 0 && <p className={styles['auth-note']}>{t('extensions.authentication.willClearHeaders')}</p>}
              {auth === 'headers' && <MCPRequestHeaders oauth={false} saved={reusableKeys} draft={headers} onChange={updateHeaders} />}
              {auth === 'oauth' && <>
                <div className={styles['auth-status']}>
                  {authorized ? <ShieldCheck size={19} aria-hidden /> : <ShieldEllipsis size={19} aria-hidden />}
                  <div><strong>{t(authorized ? 'extensions.authentication.authorized' : 'extensions.authentication.pending')}</strong>
                    {!authorized && <p>{t(source?.auth_state === 'authorized' ? 'extensions.authentication.reauthorizeAfterSave' : 'extensions.authentication.authorizeAfterSave')}</p>}
                  </div>
                </div>
                <details className={styles['auth-details']} ref={headerDetails}>
                  <summary>{t('extensions.authentication.extraHeaders')}{reusableKeys.length > 0 && <small>{reusableKeys.length}</small>}<DisclosureIcon /></summary>
                  <div><MCPRequestHeaders oauth saved={reusableKeys} draft={headers} onChange={updateHeaders} /></div>
                </details>
              </>}
            </>}
          </div>
        </section>
        {transport === 'stdio' && <section className={styles.group}>
          <h4>{t('extensions.editorAdvanced')}</h4>
          <div className={styles.panel}>
            <Form.Item name="secrets" label={t('extensions.environment')} extra={source?.mcp?.transport === 'stdio' && source.secret_configured ? t('extensions.keepSecrets') : undefined}>
              <Input.TextArea className={styles.code} autoSize={{minRows: 3,maxRows: 6}} placeholder="{}" autoComplete="off" spellCheck={false} />
            </Form.Item>
          </div>
        </section>}
      </div>
      <SettingsSaveBar dirty={dirty} busy={busy} invalid={false} pristineLabel={source ? undefined : t('extensions.newServerHint')}
        onSave={() => void save()} onReset={() => { form.resetFields(); setDirty(false); setError('') }} />
    </Form>
  </section>
}
