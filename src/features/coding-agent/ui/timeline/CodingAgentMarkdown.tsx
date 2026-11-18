import { createContext, useContext, useMemo } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentImage } from '../CodingAgentImage'
import type { CodingAgentMessageContext } from './messageContext'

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

// 保持渲染器身份稳定，流式消息到达时不卸载正在查看的图片或丢失缩放状态。
const components: Components = {
  img: MarkdownImage,
  a: ({ href, children, node }) => node?.children.some(child => child.type === 'element' && child.tagName === 'img')
    ? <span>{children}</span>
    : <a href={/^https?:\/\//i.test(href ?? '') ? href : undefined} target="_blank" rel="noreferrer">{children}</a>,
}

export function CodingAgentMarkdown({ item, text, ...context }: CodingAgentMessageContext & { item: CodingAgentItem; text: string }) {
  const indices = useMemo(() => new Map(item.attachments?.filter(value => value.kind === 'inlineImage').map(value => [value.name, value.index])), [item.attachments])
  return <Media.Provider value={{ ...context, item, indices }}><ReactMarkdown remarkPlugins={[remarkGfm]} components={components}
    urlTransform={(url, key) => key === 'src' ? url : defaultUrlTransform(url)}>{text}</ReactMarkdown></Media.Provider>
}
