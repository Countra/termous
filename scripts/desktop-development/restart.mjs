export async function stopDevelopmentProcess(child, control, timeoutMs = 10_000) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  if (control.current() !== child) throw new Error('Termous Dev 进程归属已变化，拒绝关闭其他实例')
  let failure
  let timer
  const failed = error => { failure = error }
  child.on('error', failed)
  try {
    // 由插件公开接口撤销自己的退出监听；不能依赖内部包装回调的函数身份。
    await Promise.race([
      control.exit(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Termous Dev 尚未退出，请关闭开发版后重试')), timeoutMs)
      }),
    ])
    if (failure) throw failure
    if (child.exitCode === null && child.signalCode === null) throw new Error('Termous Dev 尚未退出，不能启动新实例')
  } finally {
    clearTimeout(timer)
    child.removeListener('error', failed)
  }
}
