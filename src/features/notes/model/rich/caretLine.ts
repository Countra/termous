import { Plugin, TextSelection } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'

function caretRect(view: EditorView, block: HTMLElement, position: number) {
  const selection = view.dom.ownerDocument.getSelection()
  const anchor = selection?.anchorNode
  // 浏览器选区可能先于编辑器状态更新，等两者同步后再接管光标。
  if (!selection?.isCollapsed || !anchor || !view.dom.contains(anchor) ||
      view.posAtDOM(anchor, selection.anchorOffset) !== position) return
  if (selection.rangeCount && block.contains(anchor)) {
    // 优先使用浏览器的实际光标位置，保留折行边界和双向文本的方向。
    const rect = selection.getRangeAt(0).getBoundingClientRect()
    if (rect.height > 0) return rect
  }
  return view.coordsAtPos(position)
}

function paint(view: EditorView, host: HTMLElement, line: HTMLElement, caret: HTMLElement) {
  const {selection} = view.state
  const cursor = selection instanceof TextSelection ? selection.$cursor : null
  if (!view.editable || view.composing || !view.hasFocus() || !view.dom.ownerDocument.hasFocus() ||
      !view.dom.getClientRects().length || !cursor?.parent.isTextblock) return false

  const block = view.nodeDOM(cursor.before())
  if (!(block instanceof HTMLElement)) return false
  const rect = caretRect(view, block, cursor.pos)
  if (!rect) return false
  const bounds = block.getBoundingClientRect()
  const style = getComputedStyle(block)
  const left = bounds.left + block.clientLeft + Number.parseFloat(style.paddingLeft)
  const right = bounds.left + block.clientLeft + block.clientWidth - Number.parseFloat(style.paddingRight)
  const top = bounds.top + block.clientTop + Number.parseFloat(style.paddingTop)
  const bottom = bounds.top + block.clientTop + block.clientHeight - Number.parseFloat(style.paddingBottom)
  const lineHeight = Math.min(bottom - top, Number.parseFloat(style.lineHeight) || rect.bottom - rect.top)
  const center = (rect.top + rect.bottom) / 2
  const lineTop = Math.max(top, Math.min(center - lineHeight / 2, bottom - lineHeight))

  // 表格横向滚动时，高亮与光标都限制在表格的可见范围。
  const table = block.closest('table')
  const tableLeft = table ? table.getBoundingClientRect().left + table.clientLeft : left
  const tableRight = table ? tableLeft + table.clientWidth : right
  const lineLeft = Math.max(left, tableLeft)
  const lineRight = Math.min(right, tableRight)
  const caretTop = Math.max(lineTop, rect.top)
  const caretBottom = Math.min(lineTop + lineHeight, rect.bottom)
  if (lineHeight <= 0 || lineRight <= lineLeft || caretBottom <= caretTop ||
      (table && (rect.left < tableLeft || rect.left >= tableRight))) return false

  const parent = host.getBoundingClientRect()
  line.style.left = (lineLeft - parent.left) + 'px'
  line.style.top = (lineTop - parent.top) + 'px'
  line.style.width = (lineRight - lineLeft) + 'px'
  line.style.height = lineHeight + 'px'
  caret.style.left = (rect.left - parent.left) + 'px'
  caret.style.top = (caretTop - parent.top) + 'px'
  caret.style.height = (caretBottom - caretTop) + 'px'
  caret.style.maxWidth = table ? (tableRight - rect.left) + 'px' : ''
  return true
}

export function noteCaretLine(lineClass: string, caretClass: string) {
  return new Plugin({
    view(view) {
      const host = view.dom.parentElement!
      const document = view.dom.ownerDocument
      const line = document.createElement('div')
      const caret = document.createElement('div')
      line.className = lineClass
      caret.className = caretClass
      line.setAttribute('aria-hidden', 'true')
      caret.setAttribute('aria-hidden', 'true')
      const hide = () => { line.hidden = true; caret.hidden = true }
      hide()
      // 把绘制层放在编辑器外，避免光标和底色影响编辑器解析。
      host.append(line, caret)
      let frame = 0
      const update = () => {
        if (frame) return
        frame = requestAnimationFrame(() => {
          frame = 0
          const {left, top} = caret.style
          const wasHidden = caret.hidden
          const visible = paint(view, host, line, caret)
          line.hidden = !visible
          caret.hidden = !visible
          if (visible && (wasHidden || left !== caret.style.left || top !== caret.style.top)) {
            const animation = caret.getAnimations?.()[0]
            if (animation) animation.currentTime = 0
          }
        })
      }
      const onSelectionChange = () => { if (view.hasFocus()) update() }
      document.addEventListener('selectionchange', onSelectionChange)
      view.dom.addEventListener('focus', update)
      view.dom.addEventListener('blur', hide)
      view.dom.addEventListener('pointerup', onSelectionChange)
      view.dom.addEventListener('compositionstart', hide)
      view.dom.addEventListener('compositionend', update)
      view.dom.addEventListener('scroll', update, true)
      document.defaultView?.addEventListener('focus', update)
      document.defaultView?.addEventListener('blur', hide)
      const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : undefined
      observer?.observe(view.dom)
      update()
      return {update, destroy() {
        cancelAnimationFrame(frame)
        observer?.disconnect()
        document.removeEventListener('selectionchange', onSelectionChange)
        view.dom.removeEventListener('focus', update)
        view.dom.removeEventListener('blur', hide)
        view.dom.removeEventListener('pointerup', onSelectionChange)
        view.dom.removeEventListener('compositionstart', hide)
        view.dom.removeEventListener('compositionend', update)
        view.dom.removeEventListener('scroll', update, true)
        document.defaultView?.removeEventListener('focus', update)
        document.defaultView?.removeEventListener('blur', hide)
        line.remove()
        caret.remove()
      }}
    },
  })
}
