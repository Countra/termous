import { Button, Form, Input } from 'antd'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MCPHeaderDraft } from '../model/mcpAuthentication'
import styles from './MCPRequestHeaders.module.scss'

const reserved = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'mcp-session-id', 'mcp-protocol-version'])
const headerName = /^[!#$%&'*+.^_\x60|~0-9A-Za-z-]+$/u

function validHeaderValue(value: string) {
  // 与 Core 及 Fetch 使用的请求头值范围一致。
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (code !== 9 && (code < 32 || code === 127 || code > 255)) return false
  }
  return true
}

export function MCPRequestHeaders({ oauth, saved, draft, onChange }: {
  oauth: boolean
  saved: readonly string[]
  draft?: MCPHeaderDraft[]
  onChange(draft: MCPHeaderDraft[] | undefined): void
}) {
  const { t } = useTranslation()
  const form = Form.useFormInstance()
  const hasSaved = saved.length > 0
  const keeping = hasSaved && draft === undefined
  const clearing = hasSaved && draft?.length === 0
  const label = t('extensions.authentication.headers')
  return <div className={styles.editor} role="group" aria-label={label}>
    <p className={styles.hint}>{t(oauth ? 'extensions.authentication.extraHeadersHint' : 'extensions.authentication.headersHint')}</p>
    {keeping && <div className={styles.saved}>
      <div className={styles['saved-keys']}>
        <span>{t('extensions.authentication.savedHeaders')}</span>
        {saved.map(name => <code key={name}>{name}</code>)}
      </div>
      <div className={styles.actions}>
        <Button size="small" onClick={() => onChange([{}])}>{t('extensions.authentication.replaceHeaders')}</Button>
        {oauth && <Button type="text" size="small" onClick={() => onChange([])}>{t('extensions.authentication.clearHeaders')}</Button>}
      </div>
    </div>}
    {!keeping && <Form.List name="requestHeaders" rules={[{ validator: async (_, rows?: MCPHeaderDraft[]) => {
      if ((oauth && (!rows?.length || !hasSaved)) || rows?.some(row => row?.name?.trim())) return
      throw new Error(t('extensions.authentication.headerRequired'))
    } }]}>
      {(fields, { add, remove }, { errors }) => <>
        {hasSaved && <p className={styles.hint}>{t(clearing ? 'extensions.authentication.willClearHeaders' : 'extensions.authentication.willReplaceHeaders')}</p>}
        {fields.map(field => <div key={field.key} className={styles.row}>
          <Form.Item name={[field.name, 'name']} rules={[{
            validator: async (_, value?: string) => {
              const rows: MCPHeaderDraft[] = form.getFieldValue('requestHeaders') ?? []
              const entered = value?.trim() ?? ''
              if (!entered && !rows[field.name]?.value) return
              if (!headerName.test(entered)) throw new Error(t('extensions.authentication.invalidHeaderName'))
              const name = entered.toLowerCase()
              if (reserved.has(name) || (oauth && (name === 'authorization' || name === 'cookie'))) {
                throw new Error(t('extensions.authentication.reservedHeader'))
              }
              if (rows.some((row, index) => index !== field.name && row?.name?.trim().toLowerCase() === name)) {
                throw new Error(t('extensions.authentication.duplicateHeader'))
              }
            },
          }]}>
            <Input aria-label={t('extensions.authentication.headerName')} placeholder={t('extensions.authentication.headerName')} autoComplete="off" spellCheck={false} />
          </Form.Item>
          <Form.Item name={[field.name, 'value']} rules={[{ validator: async (_, value?: string) => {
            if (value && !validHeaderValue(value)) {
              throw new Error(t('extensions.authentication.invalidHeaderValue'))
            }
          } }]}>
            <Input.Password aria-label={t('extensions.authentication.headerValue')} placeholder={t('extensions.authentication.headerValue')} autoComplete="off" spellCheck={false} />
          </Form.Item>
          <Button type="text" icon={<Trash2 size={15} />} aria-label={t('extensions.authentication.removeHeader')} disabled={hasSaved && fields.length === 1} onClick={() => remove(field.name)} />
        </div>)}
        <Form.ErrorList errors={errors} />
        <div className={styles.actions}>
          <Button size="small" type="dashed" icon={<Plus size={14} />} onClick={() => add({})}>{t('extensions.authentication.addHeader')}</Button>
          {hasSaved && <Button type="text" size="small" onClick={() => onChange(undefined)}>{t('extensions.authentication.keepHeaders')}</Button>}
        </div>
      </>}
    </Form.List>}
  </div>
}
