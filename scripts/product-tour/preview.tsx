import { createRoot } from 'react-dom/client'
import '#shared/styles'
import '#shared/i18n'
import { ProductTourPreview } from './ProductTourPreview'
import { tourWorkflowEventsURL } from './fixture'

const nativeWebSocket = window.WebSocket
// 只有流程夹具的事件流使用内存对象，Vite 热更新等连接继续交给浏览器。
const previewWebSocket = new Proxy(nativeWebSocket, {
  construct(target, args, newTarget) {
    if (args[0] === tourWorkflowEventsURL) return { close() {} }
    return Reflect.construct(target, args, newTarget)
  },
})
window.WebSocket = previewWebSocket

const root = createRoot(document.getElementById('root')!)
root.render(<ProductTourPreview />)
import.meta.hot?.dispose(() => {
  root.unmount()
  if (window.WebSocket === previewWebSocket) window.WebSocket = nativeWebSocket
})
