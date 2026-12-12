import { useEffect, useState, type ReactNode } from 'react'
import { Server } from 'lucide-react'
import { retryRemoteRead, type Host, type RemoteHostIcons } from '#entities/remote-control'
import styles from './RemoteResources.module.scss'

// 同一连接的图标缓存按主机和版本复用 Blob。多处展示时只创建一个 URL，最后一处卸载再释放。
const imageUrls = new WeakMap<Blob, { url: string; refs: number }>()

function retainHostImage(blob: Blob) {
  let image = imageUrls.get(blob)
  if (!image) {
    image = { url: URL.createObjectURL(blob), refs: 0 }
    imageUrls.set(blob, image)
  }
  image.refs++
  const resource = image
  return {
    url: resource.url,
    release() {
      if (--resource.refs > 0) return
      imageUrls.delete(blob)
      URL.revokeObjectURL(resource.url)
    },
  }
}

export function RemoteConnectionIcon({ host, icons, children }: {
  host?: Host
  icons?: RemoteHostIcons
  children: ReactNode
}) {
  return host?.iconId && icons
    ? <RemoteHostIcon hostId={host.id} iconId={host.iconId} icons={icons} compact fallbackIcon={children} />
    : children
}

export function RemoteHostIcon({ hostId, iconId, icons, compact, fallbackIcon = <Server size={15} /> }: {
  hostId: string
  iconId: string
  icons?: RemoteHostIcons
  compact?: boolean
  fallbackIcon?: ReactNode
}) {
  const [image, setImage] = useState<{ source: RemoteHostIcons; hostId: string; iconId: string; url: string }>()
  const [failed, setFailed] = useState('')
  useEffect(() => {
    if (!icons || !iconId) return
    const abort = new AbortController()
    let resource: ReturnType<typeof retainHostImage> | undefined
    void retryRemoteRead(() => icons.load(hostId, iconId), abort.signal).then(blob => {
      if (abort.signal.aborted) return
      resource = retainHostImage(blob)
      setImage({ source: icons, hostId, iconId, url: resource.url })
    }).catch(() => { /* 图标失败只回退默认标识，不影响主机连接操作。 */ })
    return () => { abort.abort(); resource?.release() }
  }, [icons, hostId, iconId])
  const src = image?.source === icons && image?.hostId === hostId && image?.iconId === iconId && image?.url !== failed ? image?.url : undefined
  return <span className={compact ? styles['compact-host-icon'] : styles['host-icon']} aria-hidden="true">
    {src ? <img className={styles['host-image']} src={src} alt="" draggable={false} onError={() => setFailed(src)} /> : fallbackIcon}
  </span>
}
