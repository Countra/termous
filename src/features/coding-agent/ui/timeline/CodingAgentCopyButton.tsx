import { useEffect, useRef, useState } from 'react'
import { Button, Tooltip } from 'antd'
import { Check, CircleAlert, Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { writeClipboardText } from '#shared/clipboard'

export function CodingAgentCopyButton({ text, label, className }: {
  text: string; label: string; className?: string
}) {
  const { t } = useTranslation()
  const [feedback, setFeedback] = useState<{ text: string; copied: boolean }>()
  const attempt = useRef(0)
  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(undefined), 2000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function copy() {
    const current = ++attempt.current
    try {
      await writeClipboardText(text)
      if (current === attempt.current) setFeedback({ text, copied: true })
    } catch {
      if (current === attempt.current) setFeedback({ text, copied: false })
    }
  }

  const result = feedback?.text === text ? feedback : undefined
  const Icon = result ? (result.copied ? Check : CircleAlert) : Copy
  const hint = result ? t(result.copied ? 'codingAgent.copied' : 'codingAgent.copyFailed') : label
  return <Tooltip title={hint} trigger={['hover', 'focus']}>
    <Button type="text" size="small" className={className} aria-label={label} icon={<Icon size={14} aria-hidden="true" />} onClick={copy} />
  </Tooltip>
}
