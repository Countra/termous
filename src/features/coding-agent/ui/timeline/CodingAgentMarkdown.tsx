import { createContext, useContext, useMemo } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useTranslation } from 'react-i18next'
import { resolveCodingAgentFileReference, type CodingAgentItem } from '#common/coding-agent'
import { CodingAgentImage } from '../CodingAgentImage'
import { CodingAgentCopyButton } from './CodingAgentCopyButton'
import { CodingAgentFileLink } from '../attachments/CodingAgentFileLink'
import styles from './CodingAgentTimeline.module.scss'
import type { CodingAgentMessageContext } from './messageContext'
import { CodingAgentRemoteFilePreview } from './messageContext'

type MediaContext = CodingAgentMessageContext & { item: CodingAgentItem; indices: Map<string, number | undefined> }
const Media = createContext<MediaContext | undefined>(undefined)

function MarkdownImage({ src, alt }: React.ComponentProps<'img'>) {
  const media = useContext(Media), { t } = useTranslation()
  const label = alt || t('codingAgent.image')
  if (!media || typeof src !== 'string') return <span>{label}</span>
  let index = media.indices.get(src)
  if (index === undefined) {
    try { index = media.indices.get(decodeURI(src)) } catch { return <span>{label}</span> }
  }
  if (index !== undefined) return <CodingAgentImage {...media} inline index={index} title={label} />
  return /^https?:\/\//i.test(src) ? <a href={src} target="_blank" rel="noreferrer">{label}</a> : <span>{label}</span>
}

const MarkdownCodeBlock: NonNullable<Components['pre']> = ({ node, children }) => {
  const { t } = useTranslation()
  const code = node?.children[0]
  if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
  // Markdown 渲染器会补一个结束换行，其余空白和缩进都属于代码正文。
  const text = code.children.map(child => child.type === 'text' ? child.value : '').join('').replace(/\n$/, '')
  return <div className={styles['code-block']}>
    <pre tabIndex={0}>{children}</pre>
    {text.length > 0 && <CodingAgentCopyButton className={styles['copy-code']} text={text} label={t('codingAgent.copyCode')} />}
  </div>
}

function fileReference(href: string, context?: Pick<MediaContext, 'item' | 'directory'>) {
  if (context?.item.kind === 'agentMessage' || context?.item.kind === 'plan') {
    return resolveCodingAgentFileReference(href, context.directory)
  }
}

const MarkdownLink: NonNullable<Components['a']> = ({ href, children, node }) => {
  const context = useContext(Media)
  const preview = useContext(CodingAgentRemoteFilePreview)
  if (node?.children.some(child => child.type === 'element' && child.tagName === 'img')) return <span>{children}</span>
  if (/^https?:\/\//i.test(href ?? '')) return <a href={href} target="_blank" rel="noreferrer">{children}</a>
  const path = href ? fileReference(href, context) : undefined
  return path ? <CodingAgentFileLink path={path} preview={preview && context ? () => preview(context.item.turn_id, context.item.id, path) : undefined}>{children}</CodingAgentFileLink> : <span>{children}</span>
}

// 保持渲染器身份稳定，流式消息到达时不卸载正在查看的图片或丢失缩放状态。
const components: Components = {
  img: MarkdownImage,
  pre: MarkdownCodeBlock,
  a: MarkdownLink,
}

export function CodingAgentMarkdown({ item, text, ...context }: CodingAgentMessageContext & { item: CodingAgentItem; text: string }) {
  const indices = useMemo(() => new Map(item.attachments?.filter(value => value.kind === 'inlineImage').map(value => [value.name, value.index])), [item.attachments])
  return <Media.Provider value={{ ...context, item, indices }}><ReactMarkdown remarkPlugins={[remarkGfm]} components={components}
    urlTransform={(url, key) => key === 'src' || (key === 'href' && fileReference(url, { item, directory: context.directory })) ? url : defaultUrlTransform(url)}>{text}</ReactMarkdown></Media.Provider>
}
