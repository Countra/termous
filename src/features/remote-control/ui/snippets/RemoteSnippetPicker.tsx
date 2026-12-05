import { App, Button, Drawer } from 'antd'
import { FileCode2 } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteClient } from '#entities/remote-control'
import type { RemoteCopy } from '../../model/copy'
import type { SnippetInputTarget } from './RemoteSnippetDetail'
import { RemoteSnippetsWorkspace } from './RemoteSnippetsWorkspace'
import library from '../RemoteLibrary.module.scss'

interface Props {
  client: RemoteClient
  copy: RemoteCopy
  target: SnippetInputTarget
}

export function RemoteSnippetPicker({ client, copy, target }: Props) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState<string>()
  useLayoutEffect(() => {
    if (!sent) return
    if (target.capture() === sent) {
      target.onSent(sent)
      void message.success(t('remoteSnippets.sent'))
    }
    setSent(undefined)
  }, [sent, target, t, message])

  return <>
    <Button type="text" size="small" icon={<FileCode2 size={15} />} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(true)}>{t('snippets.title')}</Button>
    {!sent && <Drawer open={open} size="min(880px, 100vw)" destroyOnHidden onClose={() => setOpen(false)}
      title={<div className={library.heading}><span className={library['heading-mark']}><FileCode2 size={19} strokeWidth={1.65} aria-hidden="true" /></span>
        <div><strong>{t('snippets.title')}</strong><span title={target.name}>{target.name}</span></div>
      </div>} classNames={{ header: library['drawer-header'], body: library['drawer-body'], section: library['drawer-section'] }}
      closable={{ placement: 'end', 'aria-label': copy.close }}>
      {open && <RemoteSnippetsWorkspace client={client} copy={copy} target={{
        ...target,
        onSent: binding => { setOpen(false); setSent(binding) },
      }} />}
    </Drawer>}
  </>
}
