import { useEffect, useState } from 'react'
import { Alert, Button } from 'antd'
import { useTranslation } from 'react-i18next'

export function CodingAgentImage({ load }: { load: (signal: AbortSignal) => Promise<{ mime: string; data: string }> }) {
  const { t } = useTranslation()
  const [requested, setRequested] = useState(false), [data, setData] = useState(''), [error, setError] = useState('')
  useEffect(() => {
    if (!requested) return
    const controller = new AbortController()
    void load(controller.signal).then((value) => {
      if (!controller.signal.aborted && /^(image\/png|image\/jpeg)$/.test(value.mime)) setData(`data:${value.mime};base64,${value.data}`)
    }).catch((e: Error) => { if (!controller.signal.aborted) { setError(e.message); setRequested(false) } })
    return () => controller.abort()
  }, [load, requested])
  return <div>{error && <Alert type="info" title={error} />}{data ? <img src={data} alt={t('codingAgent.viewImage')} style={{ maxWidth: '100%', maxHeight: 400 }} /> : <Button loading={requested} onClick={() => { setError(''); setRequested(true) }}>{t('codingAgent.viewImage')}</Button>}</div>
}
