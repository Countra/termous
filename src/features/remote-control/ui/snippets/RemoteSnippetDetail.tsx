import { App, Button, Input, Modal, Tooltip } from 'antd'
import { ArrowDownToLine, Copy, FileCode2, FolderClosed, Pencil, Play, Star, Terminal } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { analyzeSnippetRisk } from '#entities/snippet'
import { remoteErrorText, type RemoteCopy } from '../../model/copy'
import { renderRemoteSnippet, type RemoteSnippet, type RemoteSnippetGroup } from '../../model/remoteSnippets'
import type { SnippetInputAction, SnippetInputResult } from '../../model/terminalInput'
import { RemoteFeedback } from '../RemoteFeedback'
import library from '../RemoteLibrary.module.scss'
import styles from './RemoteSnippets.module.scss'

export interface SnippetInputTarget {
  name: string
  available: boolean
  canPaste: boolean
  capture(): string | undefined
  send(text: string, action: SnippetInputAction, binding: string): Promise<SnippetInputResult>
  onSent(binding: string): void
}

interface Props {
  client: RemoteClient
  copy: RemoteCopy
  snippet: RemoteSnippet
  group?: RemoteSnippetGroup
  target?: SnippetInputTarget
  onEdit?: () => void
}

export function RemoteSnippetDetail({ client, copy, snippet, group, target, onEdit }: Props) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const [values, setValues] = useState<Record<string, string>>({})
  const [rendered, setRendered] = useState<string>()
  const [pending, setPending] = useState(false)
  const [issue, setIssue] = useState<string>()
  const [confirmation, setConfirmation] = useState<{ text: string; binding: string }>()
  const operation = useRef(false)
  const mounted = useRef(false)
  const needsValues = Boolean(target && snippet.variables.length)
  const preview = needsValues ? rendered : snippet.command
  const multiLine = Boolean(preview && /[\r\n]/.test(preview))
  const maxBytes = multiLine ? 16372 : 16384
  const bytes = preview ? new TextEncoder().encode(preview).length : 0
  const canSend = Boolean(preview?.trim()) && bytes <= maxBytes
  const risk = preview ? analyzeSnippetRisk(preview) : undefined

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function previewVariables() {
    if (operation.current) return
    operation.current = true
    setPending(true)
    setIssue(undefined)
    try {
      const text = await renderRemoteSnippet(client, snippet, values)
      if (mounted.current) setRendered(text)
    } catch (error) {
      if (!mounted.current) return
      setIssue(error instanceof RemoteError && error.code === 'remote_snippet_variable_missing'
        ? t('remoteSnippets.missingVariable')
        : error instanceof RemoteError && error.code === 'remote_snippet_too_long'
          ? t('remoteSnippets.tooLong')
          : remoteErrorText(copy, error))
    } finally {
      operation.current = false
      if (mounted.current) setPending(false)
    }
  }

  async function send(text: string, action: SnippetInputAction, binding?: string) {
    if (operation.current || !target) return
    if (!binding || target.capture() !== binding) {
      setConfirmation(undefined)
      setIssue(t('remoteSnippets.targetChanged'))
      return
    }
    operation.current = true
    setPending(true)
    setIssue(undefined)
    try {
      // 发送前复核已预览的版本和展开内容。离开预览或更换输入租约后，丢弃迟到的核对结果。
      const current = await renderRemoteSnippet(client, snippet, values)
      if (!mounted.current) return
      if (target.capture() !== binding) {
        setIssue(t('remoteSnippets.targetChanged'))
        return
      }
      if (current !== text) throw new RemoteError('remote_snippet_changed')
      const result = await target.send(text, action, binding)
      if (!mounted.current) return
      if (result === 'sent') {
        if (target.capture() === binding) target.onSent(binding)
        return
      }
      setIssue(t(`remoteSnippets.${result}`))
    } catch (error) {
      if (mounted.current) setIssue(remoteErrorText(copy, error))
    } finally {
      operation.current = false
      if (mounted.current) {
        setConfirmation(undefined)
        setPending(false)
      }
    }
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(preview ?? snippet.command)
      void message.success(t('remoteSnippets.copied'))
    } catch {
      setIssue(t('remoteSnippets.copyFailed'))
    }
  }

  return <div className={styles.detail}>
    <div className={library['reader-scroll']}>
      <article className={`${library.document} ${library.article}`}>
        <header className={library['article-header']}>
          {group && <div className={library['article-group']}><FolderClosed size={14} strokeWidth={1.7} aria-hidden="true" />{group.name}</div>}
          <div className={styles['article-title']}>
            <h2>{snippet.name}{snippet.favorite && <Star size={15} fill="currentColor" className={styles['title-favorite']} aria-label={t('snippets.favorited')} />}</h2>
            {onEdit && <Button size="small" type="text" icon={<Pencil size={15} />} onClick={onEdit}>{t('app.edit')}</Button>}
          </div>
          {(snippet.shell !== 'any' || snippet.tags.length > 0) && <div className={library.tags}>
            {snippet.shell !== 'any' && <span>{t(`snippets.shell.${snippet.shell}`)}</span>}
            {[...new Set(snippet.tags)].map(tag => <span key={tag}>#{tag}</span>)}
          </div>}
        </header>
        <div className={styles['detail-content']}>
          {snippet.description && <p className={styles.description}>{snippet.description}</p>}
          {target && needsValues && <form className={styles.variables} onSubmit={event => { event.preventDefault(); void previewVariables() }}>
            {snippet.variables.map(variable => <label key={variable}>
              <code>{variable}</code>
              <Input value={Object.prototype.hasOwnProperty.call(values, variable) ? values[variable] : ''} disabled={pending} onChange={event => {
                setRendered(undefined)
                setValues({ ...values, [variable]: event.target.value })
              }} />
            </label>)}
            <Button htmlType="submit" loading={pending}>{t('remoteSnippets.preview')}</Button>
          </form>}
          <div className={styles['command-block']}>
            <div className={styles['command-label']}><Terminal size={14} aria-hidden="true" />
              <span>{t(rendered ? 'remoteSnippets.preview' : 'snippets.command')}</span>
              <Tooltip title={t('remoteSnippets.copy')} trigger={['hover', 'focus']}>
                <Button aria-label={t('remoteSnippets.copy')} size="small" type="text" icon={<Copy size={14} />} onClick={() => void copyText()} />
              </Tooltip>
            </div>
            <pre><code>{preview ?? snippet.command}</code></pre>
          </div>
          {issue && <RemoteFeedback message={issue} closeLabel={copy.close} onClose={() => setIssue(undefined)} />}
          {target && multiLine && !target.canPaste && <p className={styles.hint}>{t('remoteSnippets.pasteUnavailable')}</p>}
          {bytes > maxBytes && target && <p className={styles.hint}>{t('remoteSnippets.tooLong')}</p>}
        </div>
      </article>
    </div>
    {target && <footer className={styles['detail-footer']}>
      {!target.available && <span>{t('remoteSnippets.takeControl')}</span>}
      <Button icon={<Play size={15} />} disabled={!target.available || !canSend || multiLine || bytes === 16384 || pending}
        onClick={() => {
          const binding = target.capture()
          if (binding && preview) setConfirmation({ text: preview, binding })
          else setIssue(t('remoteSnippets.targetChanged'))
        }}>{t('remoteSnippets.execute')}</Button>
      <Button type="primary" icon={<ArrowDownToLine size={15} />} loading={pending} disabled={!target.available || !canSend || multiLine && !target.canPaste}
        onClick={() => { if (preview) void send(preview, multiLine ? 'paste' : 'insert', target.capture()) }}>
        {t('remoteSnippets.insert')}
      </Button>
    </footer>}
    {target && confirmation && <Modal open centered title={t('remoteSnippets.confirmTitle')} okText={t('remoteSnippets.execute')}
      cancelText={copy.cancel} confirmLoading={pending} mask={{ closable: !pending }}
      onCancel={() => { if (!pending) setConfirmation(undefined) }}
      onOk={() => void send(confirmation.text, 'execute', confirmation.binding)}>
      <p>{t('remoteSnippets.confirmTarget', { name: target.name })}</p>
      <pre className={styles['confirm-command']}><code>{confirmation.text}</code></pre>
      {risk?.risky && <RemoteFeedback message={t('snippets.riskConfirmDescription')} />}
      <p className={styles.hint}>{t('remoteSnippets.executeBoundary')}</p>
    </Modal>}
  </div>
}

export function EmptySnippetDetail() {
  const { t } = useTranslation()
  return <div className={library['reader-state']}>
    <span className={library['reader-mark']}><FileCode2 size={27} strokeWidth={1.45} aria-hidden="true" /></span>
    <strong>{t('remoteSnippets.choose')}</strong>
  </div>
}
