import { Maximize2, Minus, Square, X } from 'lucide-react'
import { Button, Tooltip } from 'antd'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getTermousBridge } from '#shared/bridge'
import { windowControlStyles as styles } from '#shared/ui'

export function WindowControls({ onCloseError }: { onCloseError?: (error: unknown) => void }) {
  const { t } = useTranslation()
  const [isMaximized, setIsMaximized] = useState(false)

  useEffect(() => {
    const controls = getTermousBridge()?.windowControls
    void controls?.isMaximized().then(setIsMaximized).catch(() => setIsMaximized(false))
    return controls?.onMaximizeState(setIsMaximized)
  }, [])

  return (
    <div className={styles['window-controls']} aria-label={t('app.windowControls')}>
      <Tooltip title={t('app.minimize')}>
        <Button
          className={styles['window-control']}
          onClick={() => void getTermousBridge()?.windowControls?.minimize().catch(() => undefined)}
          aria-label={t('app.minimize')}
          icon={<Minus size={15} />}
        />
      </Tooltip>
      <Tooltip title={isMaximized ? t('app.restore') : t('app.maximize')}>
        <Button
          className={styles['window-control']}
          onClick={() =>
            void getTermousBridge()?.windowControls
              ?.toggleMaximize()
              .then(setIsMaximized)
              .catch(() => setIsMaximized(false))
          }
          aria-label={isMaximized ? t('app.restore') : t('app.maximize')}
          icon={isMaximized ? <Square size={13} /> : <Maximize2 size={14} />}
        />
      </Tooltip>
      <Tooltip title={t('app.close')}>
        <Button
          className={`${styles['window-control']} ${styles.danger}`}
          onClick={() => void getTermousBridge()?.windowControls?.requestClose().catch(onCloseError)}
          aria-label={t('app.close')}
          icon={<X size={15} />}
        />
      </Tooltip>
    </div>
  )
}
