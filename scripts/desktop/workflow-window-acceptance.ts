import assert from 'node:assert/strict'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { app, BrowserWindow, Menu } from 'electron'
import { DetachedWindows } from '../../electron/detached-windows/manager.ts'
import { checkTransferredLayout, checkWorkflowLayout } from './workflow-layout-acceptance.ts'
import { checkAnalysisLayout } from './analysis-layout-acceptance.ts'
import { checkOCRSelection } from './workflow-ocr-selection-acceptance.ts'
import { analysisResourceProbe } from './analysis-resource-probe.ts'

async function main() {
  const output = path.resolve(process.argv[2])
  const devURL = process.env.TERMOUS_WORKFLOW_UI_URL || 'http://127.0.0.1:5183/'
  const production = process.argv.includes('--production')
  app.setPath('userData', path.join(output, 'workflow-user-data'))
  await app.whenReady()
  Menu.setApplicationMenu(null)
  const errors: string[] = []
  app.on('web-contents-created', (_event, contents) => {
    contents.on('console-message', event => { if (event.level === 'error') errors.push(event.message) })
  })
  const host = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
    preload: path.join(output, 'host-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
  } })
  const manager = new DetachedWindows({ host: () => host, trusted: event => event.sender === host.webContents && event.senderFrame === host.webContents.mainFrame,
    reveal: () => { if (host.isMinimized()) host.restore(); host.show() }, appearance: () => ({ theme: 'dark', language: 'zh-CN' }),
    renderer: path.resolve('dist/index.html'), devURL: production ? undefined : devURL,
    preload: production ? path.resolve('dist-electron/detached-preload.cjs') : path.join(output, 'detached-preload.cjs'),
  })
  const child = () => BrowserWindow.getAllWindows().find(window => window !== host)
  const js = (window: BrowserWindow, script: string) => window.webContents.executeJavaScript(script)
  const until = async (check: () => boolean | Promise<boolean>, message: string) => {
    const deadline = Date.now() + 25000
    while (!await check()) { assert(Date.now() < deadline, message); await new Promise(resolve => setTimeout(resolve, 50)) }
  }
  const click = async (window: BrowserWindow, label: string) => {
    const value = JSON.stringify(label)
    // 菜单项包含标题和说明，按独立标题匹配，避免把说明文字当作按钮名称。
    assert(await js(window, `(()=>{const node=[...document.querySelectorAll('button,[role="menuitem"]')].find(node=>node.getAttribute('aria-label')===${value}||node.textContent.trim()===${value}||(node.getAttribute('role')==='menuitem'&&[...node.querySelectorAll('span')].some(title=>title.textContent.trim()===${value})));if(!node||node.disabled||node.getAttribute('aria-disabled')==='true')return false;node.click();return true})()`), `按钮不可用：${label}`)
  }
  const name = (window: BrowserWindow) => js(window, `document.querySelector('input[aria-label="流程名称"]')?.value??document.querySelector('button[aria-label="编辑流程名称"]')?.textContent.trim()`)
  const rename = async (window: BrowserWindow, value: string) => {
    if (!await js(window, `!!document.querySelector('input[aria-label="流程名称"]')`)) await click(window, '编辑流程名称')
    await js(window, `(()=>{const input=document.querySelector('input[aria-label="流程名称"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    await until(async () => await name(window) === value, '输入未更新')
  }
  const open = async () => {
    await click(host, '在独立窗口打开')
    await until(() => !!child()?.isVisible(), '独立窗口未就绪')
    const window = child()!
    await until(() => js(window, `!!document.querySelector('button[aria-label="返回主窗口"]')&&!document.body.inert`), '独立视图未取得编辑权')
    return window
  }
  try {
    if (production) await host.loadFile(path.join(output, 'workflow-fixture/scripts/desktop/workflow-window-preview.html'))
    else await host.loadURL(new URL('scripts/desktop/workflow-window-preview.html', devURL).href)
    // 原生输入和截图依赖真实可见窗口，不能只依赖构造参数 show:true。
    host.show(); host.focus()
    await until(() => host.isVisible() && host.isFocused(), '工作流验收窗口未显示并取得焦点')
    await until(() => js(host, `!![...document.querySelectorAll('button')].find(node=>node.textContent.includes('发布前环境检查'))`), '自动化流程库未加载')
    await js(host, `[...document.querySelectorAll('button')].find(node=>node.textContent.includes('发布前环境检查')).click()`)
    await until(async () => !!await name(host), '脚本未加载')
    await rename(host, '窗口交接中的未保存草稿')
    const detached = await open()
    detached.setSize(1440, 1000)
    const panelWidths = await checkWorkflowLayout(detached, { js, click, until })
    assert.equal(await name(detached), '窗口交接中的未保存草稿')
    await click(detached, '更多操作')
    await until(() => js(detached, `!!document.querySelector('[role="menuitem"]')`), '操作菜单未展开')
    await click(detached, '校验')
    await until(() => js(detached, `!!document.querySelector('.ant-message-notice-success')`), '独立窗口校验没有显示消息提示')
    assert(await js(detached, `![...document.querySelectorAll('main')].some(node=>node.textContent.includes('结构校验通过'))`), '校验提示不应占据编排区域')
    assert.equal(await js(detached, 'typeof window.termous'), 'undefined')
    assert.equal(host.webContents.getBackgroundThrottling(), false)
    await js(host, `window.termous.detachedWindows.open({module:'desktop-workflow',instance:'workspace'})`)
    assert.equal(BrowserWindow.getAllWindows().length, 2)
    await until(() => js(detached, `!!document.querySelector('img[alt="只读桌面截图"]')?.naturalWidth`), '受限二进制截图未显示')
    const previewImage = `document.querySelector('img[alt="只读桌面截图"]')`
    const previousFrame = await js(detached, `${previewImage}.src`)
    detached.focus()
    await js(detached, `document.querySelector('section[aria-label="画面编排"] header button[aria-label="刷新"]').focus()`)
    detached.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'R', modifiers: ['control'] })
    detached.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'R', modifiers: ['control'] })
    await until(async () => {
      const currentFrame = await js(detached, `${previewImage}?.naturalWidth ? ${previewImage}.src : ''`)
      return !!currentFrame && currentFrame !== previousFrame
    }, '独立窗口 Ctrl+R 未刷新预览截图')
    await js(detached, `[...document.querySelectorAll('strong')].find(node=>node.textContent==='打开监控面板').click()`)
    await until(() => js(detached, `!!document.querySelector('button[aria-label="执行步骤"]:enabled')`), '点击步骤的执行入口不可用')
    const beforeStep = await js(detached, `${previewImage}.src`)
    await click(detached, '执行步骤')
    await until(() => js(detached, `[...document.querySelectorAll('.ant-message-notice-success')].some(node=>node.textContent.includes('步骤已执行'))`), '未收到独立窗口执行回执')
    await until(async () => {
      const currentFrame = await js(detached, `${previewImage}?.naturalWidth ? ${previewImage}.src : ''`)
      return !!currentFrame && currentFrame !== beforeStep
    }, '执行步骤后未自动刷新画面')
    await until(() => js(detached, `!!document.querySelector('button[aria-label="归还控制"]:enabled')`), '执行步骤后不能提前归还控制')
    await click(detached, '归还控制')
    await until(() => js(detached, `!document.querySelector('button[aria-label="归还控制"]')`), '归还控制后未清除试跑状态')
    await js(detached, `[...document.querySelectorAll('strong')].find(node=>node.textContent==='读取状态文字').click()`)
    await until(() => js(detached, `!![...document.querySelectorAll('button')].find(node=>node.textContent==='测试 OCR'&&!node.disabled)`), '独立窗口 OCR 配置不可用')
    await click(detached, '测试 OCR')
    await until(() => js(detached, `!!document.querySelector('section[aria-label="文字观察"]')?.textContent.includes('Healthy')`), '独立窗口 OCR 正文与截图未完成受限转发')
    assert.equal(await js(detached, `document.querySelectorAll('[data-ocr-id]').length`), 4, '不指定范围应显示全部匹配项')
    await checkOCRSelection(detached, { js, click, until })
    await click(detached, '框选范围')
    await until(() => js(detached, `!![...document.querySelectorAll('button')].find(node=>node.textContent==='取消框选')`), '范围编辑未打开')
    assert(await js(detached, `[...document.querySelectorAll('button')].find(node=>node.textContent==='测试 OCR')?.disabled`), '未应用范围时不能用旧条件测试')
    const bounds = await js(detached, `(()=>{const r=document.querySelector('img[alt="只读桌面截图"]').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`)
    const start = { x: Math.round(bounds.x + bounds.width * 1050 / 1280), y: Math.round(bounds.y + bounds.height * 230 / 720) }
    const end = { x: Math.round(bounds.x + bounds.width * 1210 / 1280), y: Math.round(bounds.y + bounds.height * 310 / 720) }
    detached.webContents.sendInputEvent({ type: 'mouseDown', ...start, button: 'left', clickCount: 1 })
    detached.webContents.sendInputEvent({ type: 'mouseMove', ...end, button: 'left' })
    detached.webContents.sendInputEvent({ type: 'mouseUp', ...end, button: 'left', clickCount: 1 })
    await until(() => js(detached, `!![...document.querySelectorAll('button')].find(node=>node.textContent==='应用区域'&&!node.disabled)`), '真实拖动没有建立可应用范围')
    await click(detached, '应用区域')
    await until(() => js(detached, `!![...document.querySelectorAll('button')].find(node=>node.textContent==='修改范围')`), '应用范围后没有退出绘制模式')
    await click(detached, '测试 OCR')
    await until(() => js(detached, `document.querySelector('section[aria-label="文字观察"]')?.textContent.includes('匹配 1 段文字')`), '独立窗口范围未传入 OCR 测试')
    assert.deepEqual(await js(detached, `[...document.querySelectorAll('[data-ocr-id]')].map(node=>node.dataset.ocrId)`), ['1'], '覆盖层必须只显示区域内匹配项且保留原始编号')
    assert.equal(await js(detached, `document.querySelectorAll('[aria-label="OCR 匹配结果"] li').length`), 1, '列表与覆盖层的匹配集合不一致')
    await writeFile(path.join(output, 'workflow-detached-ocr.png'), (await detached.webContents.capturePage()).toPNG())
    await click(detached, '搜索全屏')
    await click(detached, '测试 OCR')
    await until(() => js(detached, `document.querySelectorAll('[data-ocr-id]').length===4`), '清除范围后未恢复全屏匹配')
    await until(() => js(detached, `document.getAnimations().every(animation=>animation.playState!=='running')`), '窗口入场动画没有结束')
    await writeFile(path.join(output, 'workflow-detached-dark.png'), (await detached.webContents.capturePage()).toPNG())
    await writeFile(path.join(output, 'workflow-host-placeholder.png'), (await host.webContents.capturePage()).toPNG())
    await click(detached, '画面分析')
    await until(() => js(detached, `!!document.querySelector('[role=dialog]')`), '分析弹层未打开')
    await click(detached, '展开历史')
    await until(() => js(detached, `!![...document.querySelectorAll('button')].find(node=>node.textContent.includes('本地工作站'))`), '分析历史没有通过媒体桥接加载')
    await js(detached, `[...document.querySelectorAll('button')].find(node=>node.textContent.includes('本地工作站')).click()`)
    await until(() => js(detached, `!!document.querySelector('img[alt="分析原图"]')?.naturalWidth&&document.querySelectorAll('[data-analysis-layout] [role=listitem]').length===2`), '结果图片、列表和几何未完成转发')
    await checkAnalysisLayout(detached, { js, click, until })
    await writeFile(path.join(output, 'workflow-analysis-detached.png'), (await detached.webContents.capturePage()).toPNG())
    await click(detached, '关闭')
    await until(() => js(detached, `!document.querySelector('[role=dialog]')&&!document.querySelector('img[alt="分析原图"]')&&document.getAnimations().every(animation=>animation.playState!=='running')`), '分析关闭未释放结果视图')
    const probe = await analysisResourceProbe(detached)
    const analysisCycles = [await probe.sample(0)]
    try { for (let cycle = 1; cycle <= 50; cycle++) {
      await click(detached, '画面分析')
      await until(() => js(detached, `!!document.querySelector('img[alt="分析原图"]')?.naturalWidth&&document.querySelectorAll('[data-analysis-layout] [role=listitem]').length===2`), `第 ${cycle} 次重新打开未恢复分析图片和结果`)
      await click(detached, '关闭')
      await until(() => js(detached, `!document.querySelector('[role=dialog]')&&!document.querySelector('img[alt="分析原图"]')&&document.getAnimations().every(animation=>animation.playState!=='running')`), '反复关闭后仍残留分析视图')
      if (cycle % 10 === 0) {
        const sample = await probe.sample(cycle)
        assert.equal(sample.activeURLs, 0, '关闭分析后仍保留新建的 Blob URL')
        analysisCycles.push(sample)
      }
    } } finally { await probe.close() }
    await writeFile(path.join(output, 'workflow-analysis-cycles.json'), JSON.stringify(analysisCycles, null, 2))
    // 提示层正常卸载会减少节点；每个关闭后的采样都不得超过基线，而非要求节点数严格相等。
    assert(analysisCycles.every(sample => sample.nodes <= analysisCycles[0].nodes), '反复开关后 DOM 持续累积')
    await click(host, '返回远程桌面')
    assert(await js(host, `!![...document.querySelectorAll('p')].find(node=>node.textContent==='模拟主页面：有未保存的修改')`), '独立出去后无法切回主页面')
    assert(!detached.isDestroyed(), '切回主页面不应关闭自动化独立窗口')
    assert.equal(await name(detached), '窗口交接中的未保存草稿')
    await click(host, '切换页面')
    assert(await js(host, `document.querySelector('section[aria-label="桌面自动化已在独立窗口打开"]')?.getBoundingClientRect().width>0`), '重新进入后没有保留独立窗口占位状态')
    await click(host, '主题')
    await click(host, '语言')
    await until(() => js(detached, `document.documentElement.dataset.theme==='light'&&!!document.querySelector('button[aria-label="Edit flow name"]')`), '主题语言未同步')
    detached.setSize(720, 700)
    await until(() => js(detached, `!!document.querySelector('[data-narrow="true"]')&&!!document.querySelector('button[aria-label="Expand library"]')&&document.documentElement.scrollWidth<=innerWidth`), '窄窗布局没有完成重排')
    await writeFile(path.join(output, 'workflow-detached-narrow-light.png'), (await detached.webContents.capturePage()).toPNG())
    detached.setSize(1440, 900)
    await click(host, '主题')
    await click(host, '语言')
    await until(() => js(detached, `document.documentElement.dataset.theme==='dark'&&!!document.querySelector('button[aria-label="编辑流程名称"]')`), '恢复主题语言失败')
    host.minimize(); await rename(detached, '最小化后继续编辑')
    host.hide(); await rename(detached, '隐藏后继续编辑')
    await click(host, '切换页面')
    await click(detached, '返回主窗口')
    await until(() => js(host, `document.body.textContent.includes('离开未保存的页面？')`), '返回没有经过导航守卫')
    await click(host, '继续编辑')
    await rename(detached, '取消返回后继续编辑')
    assert(!detached.isDestroyed())
    detached.close()
    await until(() => detached.isDestroyed(), '原生关闭没有完成交接')
    assert(await js(host, `!![...document.querySelectorAll('p')].find(node=>node.textContent==='模拟主页面：有未保存的修改')`), '原生关闭错误地发起页面导航')
    await click(host, '切换页面')
    assert.equal(await name(host), '取消返回后继续编辑')
    await checkTransferredLayout(host, panelWidths, { js, click, until })
    assert.equal(host.webContents.getBackgroundThrottling(), true)
    const second = await open()
    await checkTransferredLayout(second, panelWidths, { js, click, until })
    await rename(second, '点击返回后保留')
    await click(second, '返回主窗口')
    await until(() => second.isDestroyed(), '返回按钮没有收回窗口')
    assert.equal(await name(host), '点击返回后保留')
    await click(host, '保存')
    await until(() => js(host, `![...document.querySelectorAll('button')].find(node=>node.textContent.trim()==='运行')?.disabled`), '保存后不能启动')
    const third = await open()
    await click(third, '运行')
    await until(() => js(third, `!!document.querySelector('[role=dialog]')`), '运行配置未打开')
    await click(third, '取消')
    await until(() => js(third, `!document.querySelector('[role=dialog]')`), '独立窗口取消运行配置未生效')
    assert(!await js(third, "document.body.textContent.includes('操作未确认')"), '取消运行配置不应发送点击事件')
    await click(third, '运行')
    await until(() => js(third, `!!document.querySelector('[role=dialog]')`), '取消后无法重新打开运行配置')
    third.close()
    await until(() => third.isDestroyed(), '运行配置交接没有完成')
    await until(() => js(host, `!!document.querySelector('[role=dialog]')`), '关闭后运行配置丢失')
    const dialogRun = `(()=>{const button=[...document.querySelectorAll('[role=dialog] button')].find(node=>node.getBoundingClientRect().width>0&&node.textContent.replace(/\\s/g,'')==='运行');if(!button||button.disabled)throw new Error('运行确认按钮不可用');button.click()})()`
    await js(host, dialogRun)
    await until(() => js(host, `document.body.textContent.includes('已暂停')`), '运行结果未进入报告')
    const fourth = await open()
    await click(fourth, '单步')
    await until(() => js(fourth, `document.body.textContent.includes('已执行 1 步')`), '跨窗口单步没有确认')
    await click(fourth, '全部展开')
    await until(() => js(fourth, `document.body.textContent.includes('动作配置 · 固定版本')`), '固定版本动作详情未加载')
    await click(fourth, '返回主窗口')
    await until(() => fourth.isDestroyed(), '执行中返回失败')
    assert(await js(host, `document.body.textContent.includes('已执行 1 步')`))
    assert(await js(host, `!!document.querySelector('[aria-label="运行报告"] button[aria-expanded="true"]')`), '返回后执行详情的展开状态丢失')
    const crashed = await open()
    crashed.webContents.forcefullyCrashRenderer()
    await until(() => crashed.isDestroyed(), '崩溃窗口没有清理')
    assert(await js(host, `document.body.textContent.includes('已执行 1 步')`), '崩溃后宿主状态丢失')
    assert.equal(errors.filter(error => !error.includes('crashed')).length, 0, errors.join('\n'))
    console.log('通过：真实 Electron 单实例、受限截图与 OCR 观察、草稿交接、后台编辑、导航取消、原生关闭、运行配置、执行控制与崩溃恢复')
  } catch (error) {
    // 先固定失败状态，诊断读取或截图失败不能覆盖最初的验收错误。
    process.exitCode = 1
    console.error(error); console.error(errors.join('\n'))
    const detached = child()
    if (detached) {
      try { console.error('界面终态', await js(detached, `({dialogs:document.querySelectorAll('[role=dialog]').length,images:document.querySelectorAll('img[alt="分析原图"]').length,animations:document.getAnimations().filter(a=>a.playState==='running').map(a=>({name:a.animationName,target:a.effect?.target?.className,timing:a.effect?.getComputedTiming()}))})`)) }
      catch (error) { console.error('界面终态读取失败', error) }
    }
    console.error('窗口状态', BrowserWindow.getAllWindows().map(window => ({ id: window.id, visible: window.isVisible(), url: window.webContents.getURL() })))
    for (const [window, filename] of [[host, 'workflow-failed-host.png'], [detached, 'workflow-failed-child.png']] as const) {
      if (!window || window.isDestroyed()) continue
      try { await writeFile(path.join(output, filename), (await window.webContents.capturePage()).toPNG()) }
      catch (error) { console.error(`验收失败截图保存失败：${filename}`, error) }
    }
  } finally { manager.close(); host.destroy(); app.exit(Number(process.exitCode ?? 0)) }
}
void main().catch(error => { console.error(error); app.exit(1) })
