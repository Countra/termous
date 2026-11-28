import assert from 'node:assert/strict'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { app, BrowserWindow } from 'electron'
import { DetachedWindows } from '../../electron/detached-windows/manager.ts'
import { detachedModules } from '../../electron/detached-windows/registry.ts'

async function main() {
  const output = path.resolve(process.argv[2])
  const devURL = process.env.TERMOUS_NAVIGATION_URL ?? 'http://127.0.0.1:5183/'
  app.setPath('userData', path.join(output, 'navigation-user-data'))
  await app.whenReady()
  const errors: string[] = []
  app.on('web-contents-created', (_event, contents) => {
    contents.on('console-message', event => { if (event.level === 'error') errors.push(event.message) })
  })
  // 验收只读取合成历史；独立 userData 不访问真实会话或应用凭据。
  const host = new BrowserWindow({ width: 1280, height: 900, show: true, webPreferences: {
    preload: path.join(output, 'host-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
  } })
  const manager = new DetachedWindows({ host: () => host,
    trusted: event => event.sender === host.webContents && event.senderFrame === host.webContents.mainFrame,
    reveal: () => undefined, renderer: path.join(process.cwd(), 'dist/index.html'), devURL,
    preload: path.join(output, 'detached-preload.cjs'), appearance: () => ({ theme: 'dark', language: 'zh-CN' }), modules: detachedModules,
  })
  const child = () => BrowserWindow.getAllWindows().find(window => window !== host)
  const js = (window: BrowserWindow, script: string) => window.webContents.executeJavaScript(script)
  const until = async (check: () => Promise<boolean> | boolean, label: string) => {
    const deadline = Date.now() + 25000
    while (!await check()) {
      assert(Date.now() < deadline, label)
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  const has = (window: BrowserWindow, selector: string) => js(window, `!!document.querySelector(${JSON.stringify(selector)})`) as Promise<boolean>
  const click = (window: BrowserWindow, selector: string) => js(window, `document.querySelector(${JSON.stringify(selector)}).click()`)
  const hover = async (window: BrowserWindow, selector: string) => {
    // 索引定位可能滚动刻度列表，原生输入必须等待目标进入实际可见区域。
    await js(window, `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`)
    await js(window, 'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    const point = await js(window, `(() => { const node=document.querySelector(${JSON.stringify(selector)}), bounds=node.getBoundingClientRect(); const x=Math.round(bounds.left+bounds.width/2), y=Math.round(bounds.top+bounds.height/2); return { x, y, hit:node.contains(document.elementFromPoint(x,y)) }; })()`)
    assert(point.hit, `悬停目标不可见或被遮挡：${selector}`)
    window.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y })
    await until(() => js(window, `document.querySelector(${JSON.stringify(selector)})?.dataset.distance==='0'`), '鼠标悬停未落到指定刻度')
  }
  const wheel = async (window: BrowserWindow, deltaY: number) => {
    const point = await js(window, `(() => { const rail=document.querySelector('[data-navigation-id]').parentElement.getBoundingClientRect(); return { x:Math.round(rail.left+18), y:Math.round(rail.top+rail.height/2) }; })()`)
    window.webContents.sendInputEvent({ type: 'mouseMove', ...point })
    window.webContents.sendInputEvent({ type: 'mouseWheel', ...point, deltaX: 0, deltaY })
  }
  const centered = (window: BrowserWindow) => js(window, `(() => {
    const nav=document.querySelector('nav[aria-label="会话缩略导航"]'), rail=nav?.querySelector('[data-navigation-id]')?.parentElement;
    if (!rail) return false;
    const outer=nav.getBoundingClientRect(), inner=rail.getBoundingClientRect();
    return Math.abs(inner.top+inner.height/2-outer.top-outer.height/2)<1 && inner.height<=Math.min(outer.height*.7,420)+1
      && nav.querySelectorAll('button').length===nav.querySelectorAll('[data-navigation-id]').length;
  })()`) as Promise<boolean>
  const previewVisible = (window: BrowserWindow) => js(window, `(() => { const card=document.querySelector('[role=tooltip]'); return card && Number(getComputedStyle(card).opacity)===1; })()`) as Promise<boolean>
  const screenshot = async (window: BrowserWindow, filename: string) => {
    // DOM 就绪后再等待绘制，避免截图仍保留上一帧或入场动画。
    await js(window, 'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    await writeFile(path.join(output, filename), (await window.webContents.capturePage()).toPNG())
  }
  const previewFits = (window: BrowserWindow) => js(window, `(() => {
    const nav=document.querySelector('nav[aria-label="会话缩略导航"]'), preview=document.querySelector('[role=tooltip]'), viewport=document.querySelector('[role=log]');
    if (!nav || !preview || !viewport) return false;
    const rail=nav.getBoundingClientRect(), card=preview.getBoundingClientRect(), body=viewport.getBoundingClientRect();
    return rail.right<=body.left+1 && card.left>rail.right && card.right<=body.right && card.top>=rail.top && card.bottom<=rail.bottom;
  })()`) as Promise<boolean>
  try {
    await host.loadURL(new URL('scripts/agent/detached-preview.html?navigation=1&previewDelay=2000', devURL).href)
    // Windows 的隐藏进程启动标志可能覆盖首个窗口的 show:true，显式显示后再发送原生输入。
    host.show(); host.focus()
    await until(() => host.isVisible() && host.isFocused(), '导航验收窗口未显示并取得焦点')
    const session = '[data-agent-session-id="session-one"] button:not([aria-label])'
    await until(() => has(host, session), '合成会话未加载')
    await click(host, session)
    await until(() => has(host, '[data-navigation-id="nav-user-159"]'), '主窗口导航未加载')
    assert(await centered(host), '长列表导览没有居中或仍存在翻页按钮')
    await hover(host, '[data-navigation-id="nav-user-145"]')
    assert(await js(host, `new Promise(resolve => {
      const deadline = performance.now() + 400;
      const check = () => {
        if (document.querySelector('nav[aria-label="会话缩略导航"] [role=status], [role=tooltip]')) { resolve(false); return; }
        if (performance.now() >= deadline) resolve(true);
        else setTimeout(check, 25);
      };
      check();
    })`), '预览读取期间展示了占位或加载提示')
    await screenshot(host, 'navigation-left-pending.png')
    await until(() => previewVisible(host), '悬停预览未完成')
    assert(await previewFits(host), '左侧导航或预览超出会话区域')
    await screenshot(host, 'navigation-left-dark.png')
    await js(host, "[...document.querySelectorAll('button')].find(node=>node.textContent==='主题').click()")
    await until(() => js(host, "document.documentElement.dataset.theme==='light'"), '浅色主题未应用')
    await hover(host, '[data-navigation-id="nav-user-144"]')
    await until(() => previewVisible(host), '浅色预览未完成')
    assert(await previewFits(host), '浅色预览布局异常')
    await screenshot(host, 'navigation-left-light.png')
    await js(host, "[...document.querySelectorAll('button')].find(node=>node.textContent==='主题').click()")
    await click(host, 'button[aria-label="在独立窗口打开"]')
    await until(() => Boolean(child()?.isVisible()), '独立窗口未就绪')
    const detached = child()!
    detached.setSize(1280, 900)
    await until(() => has(detached, '[data-navigation-id="nav-user-159"]'), '独立窗口索引未通过桥接加载')
    const bodyScroll = await js(detached, "document.querySelector('[role=log]').scrollTop")
    await wheel(detached, 10000)
    await until(() => has(detached, '[data-navigation-id="nav-user-0"]'), '早期提问不可分页访问')
    assert.equal(await js(detached, "document.querySelector('[role=log]').scrollTop"), bodyScroll, '导览滚轮带动了正文')
    assert(await js(detached, `(() => {
      const anchor=document.querySelector('[data-navigation-id="nav-user-60"]');
      return Math.abs(anchor.getBoundingClientRect().top-anchor.parentElement.getBoundingClientRect().top)<1;
    })()`), '前插历史提问后原可见刻度发生跳动')
    await wheel(detached, 10000)
    await until(() => js(detached, "document.querySelector('[data-navigation-id]').parentElement.scrollTop===0"), '滚轮未能浏览最早提问')
    await js(detached, 'document.querySelector("[data-navigation-id=nav-user-0]").focus({preventScroll:true})')
    await until(() => js(detached, 'document.querySelector("[role=tooltip]")?.textContent.includes("资源与服务状态正常")'), '最终回复预览未通过桥接返回')
    assert(await previewFits(detached), '独立窗口左侧预览超出会话区域')
    await click(detached, '[data-navigation-id="nav-user-0"]')
    await until(() => has(detached, '[data-agent-message="nav-user-0"]'), '定位正文未通过宿主加载')
    await until(() => js(detached, `(() => {
      const viewport=document.querySelector('[role=log]'), message=document.querySelector('[data-agent-message="nav-user-0"]');
      return viewport && message && Math.abs(message.getBoundingClientRect().top-viewport.getBoundingClientRect().top-20)<3;
    })()`), '虚拟正文没有对齐目标提问')
    await until(() => has(detached, '[data-navigation-id="nav-user-0"][aria-current="location"]'), '导航高亮没有同步到目标提问')
    assert.equal(await js(detached, "[...document.querySelectorAll('nav')].some(node=>node.getAttribute('aria-label')==='会话缩略导航')"), true)
    await screenshot(detached, 'navigation-detached.png')
    detached.setSize(800, 900)
    await until(async () => !await has(detached, 'nav[aria-label="会话缩略导航"]'), '窄布局没有隐藏导航')
    detached.setSize(1280, 900)
    await until(() => has(detached, '[data-navigation-id="nav-user-0"]'), '恢复宽布局没有定位当前历史')
    detached.close()
    await until(() => detached.isDestroyed(), '独立窗口未完成交接')
    await until(() => has(host, '[data-agent-message="nav-user-0"]'), '收回窗口后正文位置丢失')
    await host.loadURL(new URL('scripts/agent/detached-preview.html?navigation=short', devURL).href)
    await until(() => has(host, session), '短会话夹具未加载')
    await click(host, session)
    await until(() => has(host, '[data-navigation-id="nav-user-2"]'), '短列表导航未加载')
    assert(await centered(host), '短列表导览没有垂直居中')
    assert(await js(host, "document.querySelector('[data-navigation-id]').parentElement.clientHeight===36"), '短列表被拉伸填满导览区域')
    await hover(host, '[data-navigation-id="nav-user-1"]')
    await until(() => previewVisible(host), '居中短列表的悬停预览未完成')
    assert(await previewFits(host), '短列表预览超出会话区域')
    await screenshot(host, 'navigation-short-centered.png')
    assert.equal(errors.length, 0, errors.join('\n'))
    console.log('通过：长短列表居中、无翻页箭头、真实滚轮分页与锚点、预览加载期间隐藏、深浅主题、独立窗口、跨分页定位、窄布局与交接')
  } catch (error) {
    // 先固定失败状态，诊断截图再次失败也不能把验收误报为成功。
    process.exitCode = 1
    console.error(error)
    if (errors.length) console.error(errors.join('\n'))
    for (const [window, filename] of [[host, 'navigation-failed-host.png'], [child(), 'navigation-failed-child.png']] as const) {
      if (!window || window.isDestroyed()) continue
      try { await writeFile(path.join(output, filename), (await window.webContents.capturePage()).toPNG()) }
      catch (error) { console.error(`验收失败截图保存失败：${filename}`, error) }
    }
  } finally {
    manager.close(); host.destroy(); app.exit(Number(process.exitCode ?? 0))
  }
}

void main().catch(error => { console.error(error); app.exit(1) })
