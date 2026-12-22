import { Button, Tabs, Tooltip } from 'antd'
import type {
  ComponentPropsWithoutRef,
  ReactNode,
  PointerEvent as ReactPointerEvent,
} from 'react'
import styles from './FeatureSidePanel.module.scss'
import sidePanelStyles from './SidePanelControls.module.scss'
import { PanelToggleButton } from './PanelToggleButton'

export interface FeatureSidePanelTab<Key extends string> {
  key: Key
  label: ReactNode
  tourAnchor?: string
  icon: ReactNode
  children: ReactNode
  forceRender?: boolean
}

interface FeatureSidePanelProps<Key extends string>
  extends Omit<ComponentPropsWithoutRef<'aside'>, 'children'> {
  activeKey: Key
  ariaLabel: string
  collapsed: boolean
  collapseLabel: string
  expandLabel: string
  tabs: FeatureSidePanelTab<Key>[]
  className?: string
  popupClassName?: string
  resizing?: boolean
  onActiveKeyChange: (key: Key) => void
  onCollapsedChange: (next: boolean) => void
  onResizePointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void
}

const legacyPopupClassName = 'details-tabs-dropdown'

export function FeatureSidePanel<Key extends string>({
  activeKey,
  ariaLabel,
  collapsed,
  collapseLabel,
  expandLabel,
  tabs,
  className,
  popupClassName = 'details-tabs-dropdown',
  resizing = false,
  onActiveKeyChange,
  onCollapsedChange,
  onResizePointerDown,
  ...asideProps
}: FeatureSidePanelProps<Key>) {
  const popupRootClassName = [
    popupClassName.split(/\s+/u).includes(legacyPopupClassName)
      ? styles['details-tabs-dropdown']
      : '',
    popupClassName,
  ]
    .filter(Boolean)
    .join(' ')
  const classes = [
    styles['details-panel'],
    sidePanelStyles.panel,
    'feature-side-panel',
    className,
    collapsed ? `${styles['is-collapsed']} ${sidePanelStyles['is-collapsed']}` : '',
    resizing ? sidePanelStyles['is-resizing'] : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <aside {...asideProps} className={classes}>
      {onResizePointerDown ? (
        <div
          className={`${sidePanelStyles['resize-edge']} ${sidePanelStyles['resize-edge-left']}`}
          data-panel-resize-edge
          aria-hidden="true"
          onPointerDown={onResizePointerDown}
        />
      ) : null}
      <div className={sidePanelStyles['panel-toggle-zone']}>
        <Tooltip title={collapsed ? expandLabel : collapseLabel}>
          <PanelToggleButton
            side="right"
            expanded={!collapsed}
            disabled={resizing}
            className={sidePanelStyles['panel-side-toggle']}
            onClick={() => onCollapsedChange(!collapsed)}
            aria-label={collapsed ? expandLabel : collapseLabel}
          />
        </Tooltip>
      </div>
      {collapsed ? (
        <div className={`${styles['details-collapsed-rail']} details-collapsed-rail`} aria-label={ariaLabel}>
          {tabs.map((item) => (
            <Tooltip key={item.key} title={item.label} placement="left">
              <Button
                type="text"
                className={[
                  styles['details-rail-tab'],
                  'details-rail-tab',
                  activeKey === item.key ? `${styles['is-active']} is-active` : '',
                ].filter(Boolean).join(' ')}
                aria-label={String(item.label)}
                data-tour={item.tourAnchor}
                icon={item.icon}
                onClick={() => {
                  onActiveKeyChange(item.key)
                  onCollapsedChange(false)
                }}
              />
            </Tooltip>
          ))}
        </div>
      ) : null}
      <div
        className={[
          styles['details-content-shell'],
          'details-content-shell',
          collapsed ? `${styles['is-hidden']} is-hidden` : '',
        ].filter(Boolean).join(' ')}
        aria-hidden={collapsed}
      >
        <Tabs
          className={`${styles['details-tabs']} details-tabs`}
          classNames={{ popup: { root: popupRootClassName } }}
          size="small"
          activeKey={activeKey}
          destroyOnHidden={false}
          onChange={(key) => onActiveKeyChange(key as Key)}
          items={tabs.map((item) => ({
            key: item.key,
            label: item.tourAnchor ? <span data-tour={item.tourAnchor}>{item.label}</span> : item.label,
            children: item.children,
            forceRender: item.forceRender,
          }))}
        />
      </div>
    </aside>
  )
}
