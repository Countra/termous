import type { ReactNode } from 'react'
import { ChevronDown, CircleAlert, LaptopMinimal, Monitor, Pause, Unplug } from 'lucide-react'
import styles from './RemoteConnectionPanel.module.scss'

interface PanelProps {
  state: 'busy' | 'failed' | 'paused' | 'idle'
  title: string
  message?: ReactNode
  children?: ReactNode
  details?: ReactNode
}

export function RemoteConnectionPanel({ state, title, message, children, details }: PanelProps) {
  const Icon = state === 'failed' ? CircleAlert : state === 'paused' ? Pause : Unplug
  return <div className={styles.viewport}>
    <div className={styles.panel} data-state={state}>
      <div className={styles.link} aria-hidden="true">
        <span><LaptopMinimal size={23} /></span>
        <i />
        {state === 'busy' ? <div className={styles.signal}><b /><b /><b /></div> : <Icon size={19} />}
        <i />
        <span><Monitor size={22} /></span>
      </div>
      <h1 aria-live="polite">{title}</h1>
      {message && <p role={state === 'failed' ? 'alert' : undefined}>{message}</p>}
      {children && <div className={styles.actions}>{children}</div>}
      {details}
    </div>
  </div>
}

// 诊断面板只显示已识别的协议码，不展示底层异常正文或连接地址。
const diagnosticCode = /^(?:desktop|remote|rdp|ssh)_[a-z0-9_]{1,80}$/

export function RemoteFailureDetails({ zh, code, first, children }: {
  zh: boolean; code?: string; first?: string; children?: ReactNode
}) {
  const valid = code && diagnosticCode.test(code)
  if (!valid && !children) return null
  return <details className={styles.details}>
    <summary>{zh ? '连接详情' : 'Connection details'}<ChevronDown size={14} aria-hidden="true" /></summary>
    <dl>
      {children}
      {first && first !== code && diagnosticCode.test(first) && <div><dt>{zh ? '首次错误' : 'First error'}</dt><dd><code>{first}</code></dd></div>}
      {valid && <div><dt>{zh ? '错误码' : 'Error code'}</dt><dd><code>{code}</code></dd></div>}
    </dl>
  </details>
}
