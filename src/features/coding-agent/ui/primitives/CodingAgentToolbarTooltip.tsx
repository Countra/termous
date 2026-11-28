import { cloneElement, forwardRef, useState, type DOMAttributes, type ReactElement } from 'react'
import { Tooltip, type TooltipProps, type TooltipRef } from 'antd'

interface Props extends Pick<TooltipProps, 'id' | 'title' | 'disabled'> {
  children: ReactElement<Pick<DOMAttributes<HTMLElement>, 'onFocus' | 'onBlur'>>
}

export const CodingAgentToolbarTooltip = forwardRef<TooltipRef, Props>(function CodingAgentToolbarTooltip({ children, disabled, ...props }, ref) {
  const [focused, setFocused] = useState(false)
  // 显式收起提示，保留退场动画期间的文案和按钮的焦点。
  const open = disabled || props.title == null ? false : focused || undefined

  // 焦点由 React 状态驱动，避免弹窗在提交期间移交焦点时同步刷新提示层。
  return <Tooltip {...props} ref={ref} placement="bottom" arrow={false} trigger="hover"
    open={open} mouseEnterDelay={0.35} mouseLeaveDelay={0} destroyOnHidden>
    {cloneElement(children, {
      onFocus(event) {
        children.props.onFocus?.(event)
        setFocused(event.currentTarget.matches(':focus-visible'))
      },
      onBlur(event) {
        children.props.onBlur?.(event)
        setFocused(false)
      },
    })}
  </Tooltip>
})
