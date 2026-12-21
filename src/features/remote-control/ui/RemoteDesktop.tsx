import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, ConfigProvider, Input, Modal, Popconfirm } from 'antd'
import { RotateCcw, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { RemoteDesktopSession, recoverableMediaFailure, type DesktopResume, type DesktopSessionEvents, type DesktopState, type DesktopTarget, type DesktopMediaSnapshot, type H264ReceiverState } from '@termous/remote-protocol/desktop'
import { desktopStartupCapability, type DesktopStartupRetry, type DesktopDiagnosticStage } from '@termous/remote-protocol/desktop'
import { DesktopPresentationControls } from '#entities/desktop-presentation'
import type { RemoteDesktopMediaChanged } from '#entities/remote-desktop'
import type { PresentationState } from '#entities/remote-desktop'
import type { DesktopResolutionState, PresentationPreference } from '@termous/remote-protocol/presentation'
import type { RemoteLocalTask } from '#common/contracts'
import type { RemoteClient, Session } from '#entities/remote-control'
import { termousPopconfirmProps } from '#shared/ui'
import { bindDesktopInput } from '../model/desktopInput'
import { desktopCopy, desktopErrorText, desktopFailureTitle, desktopRetryAllowed, desktopTargetError } from '../model/desktopCopy'
import styles from './RemoteDesktop.module.scss'
import { DesktopCursorOverlay } from './DesktopCursorOverlay'
import { type CursorState, updateCursor } from '../model/desktopCursor'
import { RemoteDesktopFiles } from './RemoteDesktopFiles'
import { RemoteDesktopToolbar } from './desktop/RemoteDesktopToolbar'
import { DesktopMediaStatusBar } from './desktop/DesktopMediaStatusBar'
import { DesktopAudioButton } from './desktop/DesktopAudioButton'
import { DesktopWindowActions } from './desktop/DesktopWindowActions'
import { DesktopRouteWait } from './desktop/DesktopRouteWait'
import { RemoteConnectionPanel, RemoteFailureDetails } from './RemoteConnectionPanel'
import { DesktopProgress, DesktopFailureDetails } from './desktop/DesktopProgress'
import { DirectTransferAction } from './direct-transfer/DirectTransferAction'
import { desktopAudioPreference } from '../model/desktopAudioPreference'
import { DesktopRecovery, type DesktopAttempt } from '../model/desktopRecovery'
import type { DesktopAudioView } from '@termous/remote-protocol/desktop'

type Challenge = Parameters<DesktopSessionEvents['challenge']>[0]
type Reply = Awaited<ReturnType<DesktopSessionEvents['challenge']>>

type DesktopProps = { title?: string; onMediaDetails?: RemoteDesktopMediaChanged; client: RemoteClient; active: boolean; localTasks?: RemoteLocalTask[]; changed?: () => void } & ({ session: Session; target?: never; onHostClosed?: never } | { session?: never; target: DesktopTarget; onHostClosed?: (reason: string) => void })

export function RemoteDesktop({ title, onMediaDetails, client, session, target: hostTarget, onHostClosed, active, localTasks = [], changed = () => {} }: DesktopProps) {
  const id = session?.id ?? '', generation = session?.generation ?? 0n, engine = session?.engine ?? 'host'
  const preferenceID = hostTarget ? `${hostTarget.instanceId}:${hostTarget.sourceId}` : id
  const preferenceGeneration = hostTarget?.sourceGeneration ?? generation
  const { i18n } = useTranslation()
  const copy = desktopCopy(i18n.language?.startsWith('zh') ?? false)
  const root = useRef<HTMLDivElement>(null), canvas = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null)
  // 窗口模式下浮层挂到页面，避免被会话容器裁剪。全屏时浮层必须属于当前全屏元素。
  const getContainer = useCallback(() => {
    const target = root.current
    return target && document.fullscreenElement === target ? target : document.body
  }, [])
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    const changed = () => setFullscreen(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  const preferences = hostTarget ? client.hostPresentations : client.presentations
  const entry = useMemo(() => preferences.capture(preferenceID, preferenceGeneration), [preferences, preferenceID, preferenceGeneration])
  const preference = entry.preference
  const audioPreference = useMemo(() => desktopAudioPreference(client.accountScope, client.connection?.scope?.host_id, JSON.stringify([engine, preferenceID, String(preferenceGeneration)])), [client, engine, preferenceID, preferenceGeneration])
  const [audioState, setAudio] = useState<{ session: RemoteDesktopSession; value: DesktopAudioView }>()
  const [visible, setVisible] = useState(!document.hidden)
  const [systemAudioAvailable, setSystemAudioAvailable] = useState(!client.bridge.onDesktopAudioAvailable)
  const restoredAudio = useRef(false)
  const [presentation, setPresentation] = useState<PresentationState>()
  const [presentationEpoch, setPresentationEpoch] = useState(0)
  const [resolution, setResolution] = useState<DesktopResolutionState>()
  const [sample, setSample] = useState<DesktopMediaSnapshot>()
  const mediaPath = useRef<DesktopMediaSnapshot['path']>('unknown')
  const [receiver, setReceiver] = useState<H264ReceiverState>()
  const mediaCallback = useRef(onMediaDetails)
  mediaCallback.current = onMediaDetails
  const mediaKey = hostTarget ? 'host' : id
  const runtime = useRef<RemoteDesktopSession>(undefined)
  const retry = useRef<{ client: RemoteClient; entry: typeof entry; resume?: DesktopResume; startup?: DesktopStartupRetry }>(undefined)
  const lastView = useRef<DesktopAttempt>(undefined)
  const [cancelled, setCancelled] = useState<{ client: RemoteClient; engine: string; id: string }>()
  const cancelledHere = cancelled?.client === client && cancelled.id === preferenceID && cancelled.engine === engine
  const [stage, setStage] = useState<DesktopDiagnosticStage>()
  const lastStage = useRef<DesktopDiagnosticStage>(undefined)
  const [elapsed, setElapsed] = useState(0)
  const [recovery] = useState(() => new DesktopRecovery())
  const closing = useRef(Promise.resolve())
  const nativeNext = useRef(false)
  const replaceNext = useRef<{ client: RemoteClient; entry: typeof entry }>(undefined)
  const pending = useRef(false)
  const reply = useRef<((value: Reply) => void) | undefined>(undefined)
  const [cursor, setCursor] = useState<CursorState>()
  const [challenge, setChallenge] = useState<Challenge>()
  const [password, setPassword] = useState(''), [username, setUsername] = useState('')
  const [phase, setPhase] = useState('idle'), [error, setError] = useState(''), [state, setState] = useState<DesktopState>()
  const [attempt, setAttempt] = useState(0)
  const [retainedVnc, setRetainedVnc] = useState<{ client: RemoteClient; entry: typeof entry }>()
  const [working, setWorking] = useState(false), [tool, setTool] = useState<'text' | 'clipboard'>()
  const [scaleChoice, setScaleChoice] = useState<{ scope: PresentationPreference; fit: boolean }>()
  const fit = scaleChoice?.scope === preference ? scaleChoice.fit : true
  const setFit = (value: boolean) => setScaleChoice({ scope: preference, fit: value })
  const [text, setText] = useState(''), [remoteClipboard, setRemoteClipboard] = useState('')
  const targetFailed = session && ['failed', 'closed', 'stopping'].includes(session.state)
  const waitingKey = !!session?.hostKeyChallengeId && client.connection.capabilities?.includes(desktopStartupCapability)
  const targetReady = hostTarget ? true : generation > 0n && !targetFailed && !waitingKey
  const keepViewing = engine === 'vnc' && retainedVnc?.client === client && retainedVnc.entry === entry
  const running = targetReady && !cancelledHere && (active || keepViewing)
  const [routeFailed, setRouteFailed] = useState(false)
  const waitingRoute = !running && active && !cancelledHere && !targetFailed && !!session && (!generation || waitingKey)
  const canRetry = useRef(false)
  canRetry.current = running && active && visible
  const cancelStart = () => {
    retry.current = undefined
    setCancelled({ client, engine, id: preferenceID })
  }
  const manualRetry = () => {
    retry.current = undefined
    lastView.current = undefined
    setCancelled(undefined)
    setAttempt(value => value + 1)
  }
  useEffect(() => () => mediaCallback.current?.(mediaKey), [mediaKey])
  useEffect(() => {
    setTool(undefined); setText(''); setRemoteClipboard('')
    setAudio(undefined); restoredAudio.current = false
    // 接替只用于确认时的会话。已经隐藏或换代时丢弃这次操作。
    const replace = replaceNext.current?.client === client && replaceNext.current.entry === entry
    replaceNext.current = undefined
    if (!running || !canvas.current || !video.current) {
      retry.current = undefined
      setRetainedVnc(undefined)
      setStage(undefined)
      setPhase('idle'); setError(''); setChallenge(undefined); setPassword(''); setUsername('')
      return
    }
    let alive = true
    const abort = new AbortController()
    const local = retry.current
    const continuing = local?.client === client && local.entry === entry
    const previous = lastView.current?.client === client && lastView.current.id === id &&
      lastView.current.engine === engine ? lastView.current : undefined
    if (!continuing && (!previous || previous.generation === generation)) {
      recovery.begin()
      lastStage.current = undefined
      setElapsed(0)
    }
    setStage(undefined)
    const view = new RemoteDesktopSession({ receiverPolicy: nativeNext.current ? 'native' : client.bridge?.desktopReceiverPolicy, capabilities: client.connection?.capabilities, onICE: listener => client.onEvent(event => { if (event.value.case === 'desktopIce') listener(event.value.value) }), protocol: engine === 'rdp' || engine === 'vnc' ? engine : undefined, onStreamState: listener => client.onEvent(event => { if (event.value.case === 'desktopStreamState') listener(event.value.value) }), request: value => client.desktop(value), ice: () => client.desktopICE(), diagnostic: client.bridge.desktopDiagnostic ? value => client.bridge.desktopDiagnostic!(client.connection.id, value) : undefined, diagnosticDebug: client.bridge.debugMode }, id, generation, {
      inputReset: () => { if (alive) { restoredAudio.current = false; setCursor(undefined); setTool(undefined); setText('') } },
      resolution: value => { if (alive) setResolution(value) },
      presentation: value => { if (alive) setPresentation(value) },
      stage: value => {
        if (!alive) return
        if (value !== 'startup_status') lastStage.current = value
        setStage(value)
      },
      retryStartup: (startup, reason) => {
        if (!alive || !canRetry.current || !recovery.reserve(reason, startup.deadline)) return false
        retry.current = { client, entry, startup }
        setAttempt(value => value + 1)
        return true
      },
      state: value => { if (alive) setState({ ...value }) },
      status: (phase, reason) => {
        if (!alive) return
        if (phase !== 'viewing') restoredAudio.current = false
        recovery.observe(phase === 'viewing')
        setPhase(phase)
        setError(reason ?? '')
        // 首帧确认后才跨标签保留观看，未完成的 VNC 交接随标签离开取消。
        if (engine === 'vnc' && phase === 'viewing') setRetainedVnc({ client, entry })
        if (phase === 'closed') {
          setElapsed(recovery.elapsed)
          if (lastView.current && lastView.current.operationId === view.startupOperationId) {
            if (reason && (!desktopRetryAllowed(reason) || reason === 'desktop_vnc_exclusive_confirmation')) lastView.current.gate = reason
            else if (view.exclusiveVnc && reason !== 'desktop_vnc_target_timeout') lastView.current.gate = 'desktop_vnc_exclusive_confirmation'
          }
          if (hostTarget && reason) onHostClosed?.(reason)
          if (engine === 'vnc') setRetainedVnc(undefined)
          reply.current?.({ accept: false }); reply.current = undefined
          setChallenge(undefined); setPassword(''); setUsername('')
        }
        if (phase === 'closed' && reason && canRetry.current && !document.hidden) {
          const resume = view.resumeIntent
          const retryMedia = resume && (recoverableMediaFailure(reason) || reason === 'desktop_display_changed' && engine === 'rdp')
          if ((retryMedia || !hostTarget && !view.startupOperationId && reason === 'desktop_display_changed') &&
              recovery.reserve(reason, resume?.deadline)) {
            retry.current = { client, entry, resume: retryMedia ? resume : undefined }
            setAttempt(value => value + 1)
          }
        }
      },
      audio: value => { if (alive) setAudio({ session: view, value }) },
      clipboard: value => { if (alive) setRemoteClipboard(value) },
      media: value => {
        if (!alive) return
        if (value) mediaPath.current = value.path
        setSample(value)
      },
      receiver: value => { if (alive) setReceiver(value) },
      cursor: value => { if (alive) setCursor(previous => updateCursor(previous, value)) },
      challenge: challenge => new Promise(resolve => { if (!alive) { resolve({ accept: false }); return }; reply.current?.({ accept: false }); const timer = setTimeout(() => { reply.current = undefined; setChallenge(undefined); resolve({ accept: false }) }, 90_000); reply.current = value => { clearTimeout(timer); resolve(value) }; setPassword(''); setUsername(''); setChallenge(challenge) }),
    }, preference, hostTarget)
    nativeNext.current = false
    mediaPath.current = 'unknown'
    runtime.current = view
    setPresentationEpoch(value => value + 1)
    pending.current = false
    setWorking(false); setPhase(continuing ? 'recovering' : 'connecting'); setChallenge(undefined); setPassword(''); setUsername('')
    setResolution(undefined); setSample(undefined); setReceiver(undefined); setPresentation(undefined); setState(undefined); setCursor(undefined); setError('')
    const unbind = bindDesktopInput(video.current, view, () => { view.close(); setPhase('closed'); setError('desktop_input_uncertain') })
    const target = canvas.current, player = video.current
    // 等待旧附着撤销，避免重连与自身争抢席位。
    void closing.current.then(async () => {
      await entry.ready
      if (!alive) return
      retry.current = undefined
      const resume = continuing ? local.resume : client.pendingDesktop
      let startup = continuing ? local.startup : undefined
      if (!resume && !startup && previous?.gate) {
        setPhase('closed'); setError(previous.gate)
        return
      }
      // 同一会话换代不能走普通加入，以免覆盖新观看者或沿用已撤销的权限。
      if (!resume && !startup && !hostTarget && previous && previous.generation !== generation && previous.operationId) {
        setStage('startup_status')
        setPhase('recovering')
        startup = await recovery.successor(previous, generation, abort.signal)
        if (!alive) return
        if (!canRetry.current) throw new Error('desktop_generation_stale')
      }
      if (resume) {
        client.pendingDesktop = undefined
        if (!continuing && !recovery.reserve('', resume.deadline)) throw new Error('desktop_recovery_timeout')
      }
      const start = view.start(target, player, replace, resume, startup)
      const operationId = view.startupOperationId
      if (operationId) lastView.current = { client, id, engine, generation, operationId }
      await start
      // 宿主可能未为本次观看启用启动记录，保留旧端的正常重连行为。
      if (alive && !view.startupOperationId && lastView.current?.operationId === operationId) lastView.current = undefined
    }).catch(reason => {
      if (!alive) return
      setPhase('closed')
      setElapsed(recovery.elapsed)
      setError(reason instanceof Error && /^(desktop|remote|rdp)_[a-z0-9_]{1,80}$/.test(reason.message) ? reason.message : 'desktop_startup_uncertain')
    })
    return () => {
      alive = false
      if (lastView.current && lastView.current.operationId === view.startupOperationId) {
        lastView.current.deadline = view.startupDeadline
        lastView.current.exclusive = view.exclusiveVnc
      }
      abort.abort(); recovery.stop(); unbind()
      // 先同步取消旧会话，再唤醒验证弹窗，避免切换标签时误把关闭弹窗提交为拒绝。
      const closed = view.close()
      closing.current = closing.current.then(() => closed)
      reply.current?.({ accept: false }); reply.current = undefined
      runtime.current = undefined
    }
  }, [client, engine, id, generation, hostTarget, onHostClosed, running, attempt, preference, entry, recovery])
  useEffect(() => {
    const view = runtime.current
    if (!view || !active || !visible) return
    client.activeDesktop = view
    return () => { if (client.activeDesktop === view) client.activeDesktop = undefined }
  }, [client, active, running, visible, attempt, entry, hostTarget])
  useEffect(() => {
    // 新播放器就绪后恢复本会话的缩放；连接代次变化由偏好作用域重置。
    if (phase === 'viewing') runtime.current?.display(fit)
  }, [fit, phase, attempt])
  useEffect(() => {
    const changed = () => {
      if (document.hidden) { restoredAudio.current = false; runtime.current?.suspendAudio() }
      setVisible(!document.hidden)
    }
    document.addEventListener('visibilitychange', changed)
    changed()
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
  useEffect(() => {
    setSystemAudioAvailable(!client.bridge.onDesktopAudioAvailable)
    if (!client.bridge.onDesktopAudioAvailable) return
    return client.bridge.onDesktopAudioAvailable(available => {
      if (!available) { restoredAudio.current = false; runtime.current?.suspendAudio() }
      setSystemAudioAvailable(available)
    })
  }, [client])
  const audio = audioState?.session === runtime.current ? audioState?.value : undefined
  const audioReady = running && phase === 'viewing' && visible && active && systemAudioAvailable && runtime.current?.audioReady === true
  useEffect(() => {
    if (!audioReady) { restoredAudio.current = false; return }
    const view = runtime.current
    if (!view || audioState?.session !== view || audioState.value.status !== 'off' || restoredAudio.current) return
    restoredAudio.current = true
    if (audioPreference.enabled()) void view.setAudio(true)
  }, [audioReady, audioState, audioPreference])
  const toggleAudio = (enabled: boolean) => {
    const view = runtime.current
    if (!view || audioState?.session !== view) return
    audioPreference.save(enabled)
    restoredAudio.current = true
    void view.setAudio(enabled)
  }
  const act = async (action: () => Promise<unknown>) => {
    if (pending.current) return
    const view = runtime.current
    pending.current = true
    setWorking(true)
    // 核对上次连接或等待清理时保留原异常和操作门禁，避免短暂显示普通重试。
    if (phase !== 'closed') setError('')
    try { await action() } catch (error) { if (runtime.current === view) setError(error instanceof Error ? error.message : 'desktop_operation_failed') } finally { if (runtime.current === view) { pending.current = false; setWorking(false) } }
  }
  const answer = (accept: boolean) => { const respond = reply.current; reply.current = undefined; setChallenge(undefined); respond?.({ accept, password, username }); setPassword(''); setUsername('') }
  const replaceViewer = () => {
    if (!active || !running) return
    replaceNext.current = { client, entry }
    manualRetry()
  }
  const previousOperationId = runtime.current?.startupOperationId ||
    (lastView.current?.client === client && lastView.current.id === id && lastView.current.engine === engine ? lastView.current.operationId : undefined)
  const recheck = async () => {
    const view = runtime.current
    if (!previousOperationId) return
    try {
      const { startup } = await client.desktop({ action: 'startup_status', previousOperationId,
        sessionId: id, connectionGeneration: generation, target: hostTarget })
      if (runtime.current !== view) return
      if (startup && !startup.uncertain && startup.cleanup === 'released') {
        const exclusive = view?.exclusiveVnc || lastView.current?.exclusive
        if (lastView.current?.operationId === previousOperationId) lastView.current.gate = exclusive ? 'desktop_vnc_exclusive_confirmation' : undefined
        setError(exclusive ? 'desktop_vnc_exclusive_confirmation' : 'desktop_generation_stale')
        return
      }
    } catch {
      // 查询失败不能证明旧资源已经释放。
    }
    if (runtime.current === view) setError('desktop_startup_uncertain')
  }
  const reconnectNative = async () => {
    const current = runtime.current
    await current?.close()
    // 等待清理期间目标或运行代次可能已经改变，旧操作不能重启新的观看会话。
    if (runtime.current !== current) return
    if (!current?.cleanupConfirmed) throw new Error('desktop_cleanup_uncertain')
    nativeNext.current = true
    setAttempt(value => value + 1)
  }
  const owned = active && running && phase === 'viewing' && runtime.current?.owned === true
  const windowManagement = runtime.current?.windowManagement === true
  const windowManagementAvailable = active && running && runtime.current?.windowManagementAvailable === true
  const holdsControl = running && (phase === 'viewing' || windowManagement) && runtime.current?.holdsControl === true
  useEffect(() => {
    mediaCallback.current?.(mediaKey, running && active && visible ? { connectionId: client.connection.id, title: title || session?.name || hostTarget?.sourceId || id, transport: engine === 'vnc' ? 'rfb' : 'h264', phase, controlling: holdsControl, presentation, receiver, sample: phase === 'viewing' ? sample : undefined } : undefined)
  }, [mediaKey, client, title, session?.name, hostTarget?.sourceId, id, engine, phase, holdsControl, presentation, receiver, sample, running, active, visible])
  useEffect(() => {
    if (!owned) { setTool(undefined); setText('') }
  }, [owned])
  const readClipboard = () => {
    const view = runtime.current
    if (!view) return
    void act(async () => {
      const value = await view.readClipboard()
      if (runtime.current === view) setText(value)
    })
  }
  const sendText = () => {
    const view = runtime.current
    if (!view || !tool) return
    void act(async () => {
      await view.command(tool, text)
      if (runtime.current === view) { setText(''); setTool(undefined) }
    })
  }
  const zh = i18n.language.startsWith('zh')
  const stream = state?.streamState
  const popupNotice = stream?.windowPopupStatus === 'view_only'
    ? (zh ? '部分弹层仅可查看' : 'Some pop-ups are view-only')
    : stream?.windowPopupStatus === 'limited'
      ? (zh ? '部分弹层暂时无法显示' : 'Some pop-ups are unavailable')
      : undefined
  const pauseReason = stream?.status === 'paused' || stream?.status === 'restricted' ? stream.reason : undefined
  const minimized = running && phase === 'paused' && pauseReason === 'window_minimized'
  const restoring = running && phase === 'paused' && (stream?.status === 'recovering' || error === 'desktop_session_resuming')
  const pauseNotice = phase === 'paused' && (error === pauseReason || error === 'desktop_session_resuming'
    || error === 'desktop_session_locked' || error === 'desktop_session_paused')
  const controlOccupied = !holdsControl && !!state?.control
  const pausedStatus = pauseReason || error
  const controllerStatus = holdsControl ? copy.control : state?.control ? ['local', 'local-viewer'].includes(state.control.owner) ? copy.local : copy.other : copy.watching
  const failed = running && phase === 'closed'
  const starting = running && ['connecting', 'idle', 'recovering'].includes(phase)
  const busy = starting || waitingRoute && !routeFailed || restoring
  const targetError = targetFailed && session.state === 'failed' ? session.errorCode.toLowerCase() : undefined
  const status = targetError !== undefined ? desktopFailureTitle(targetError || 'desktop_target_failed', engine, zh)
    : targetFailed ? copy.failed
    : failed ? desktopFailureTitle(error, engine, zh)
    : waitingRoute ? routeFailed ? copy.routeUnavailable : copy.connecting
    : !running ? copy.paused
    : phase === 'viewing' ? controllerStatus
    : phase === 'recovering' || restoring ? copy.recovering
    : phase === 'paused' ? pausedStatus ? desktopErrorText(pausedStatus, copy) : copy.paused
    : copy.connecting
  const errorText = desktopErrorText(error, copy)
  const errorCode = /^(?:desktop|remote|rdp)_[a-z0-9_]{1,80}$/.test(error) ? error : 'desktop_operation_failed'
  const certificate = challenge && (challenge.kind === 'certificate' || challenge.kind === 'vnc_certificate' || challenge.kind === 'ssh_certificate')
  const media = { connectionId: client.connection.id, title: title || session?.name || copy.hostDesktop, transport: engine === 'vnc' ? 'rfb' as const : 'h264' as const, phase: running && active ? phase : 'idle', presentation, receiver, sample }
  return <ConfigProvider getPopupContainer={getContainer}><div className={styles.desktop} ref={root}>
    <RemoteDesktopToolbar copy={copy} label={engine === 'host' ? hostTarget?.sourceKind === 'window' ? windowManagement ? (zh ? '窗口' : 'Window') : copy.viewOnlyWindow : copy.hostDesktop : engine.toUpperCase()} status={status} busy={busy} viewing={running && phase === 'viewing'}
      holdsControl={holdsControl} controlAvailable={windowManagement && holdsControl || windowManagementAvailable || phase === 'viewing' && runtime.current?.controlAvailable === true && state?.capabilities.includes('pointer') === true} working={working}
      keyboardAvailable={owned && state?.capabilities.includes('text') === true} clipboardAvailable={owned && state?.capabilities.includes('clipboard') === true}
      fit={fit} fullscreen={fullscreen} onControl={() => void act(() => holdsControl ? runtime.current!.release() : runtime.current!.acquire(true))}
      onScale={setFit} onTool={tool => { setText(tool === 'clipboard' ? remoteClipboard : ''); setTool(tool) }}
      onFullscreen={() => void act(async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await root.current?.requestFullscreen() })}
      audio={audio && <DesktopAudioButton value={audio} zh={i18n.language.startsWith('zh')} disabled={!audioReady} toggle={toggleAudio} />}
      directTransfer={fullscreen ? <DirectTransferAction compact /> : undefined}
      windowActions={windowManagement && <DesktopWindowActions window={state?.window} disabled={!windowManagementAvailable || !holdsControl || working} zh={zh} onAction={action => void act(async () => { await runtime.current!.windowAction(action) })} />}
      files={session && state?.capabilities.includes('files') ? <RemoteDesktopFiles key={`${session.id}:${session.generation}`} client={client} session={session} desktop={runtime.current} available={active && phase === 'viewing'} localTasks={localTasks} changed={changed} getContainer={getContainer} /> : null}
      presentation={<DesktopPresentationControls getContainer={getContainer} sessionKey={String(presentationEpoch)}
        scale={fit ? 'fit' : 'actual'} onScale={mode => setFit(mode === 'fit')}
        state={presentation} disabled={!active || phase !== 'viewing'}
        onChange={(value, retryTarget) => runtime.current?.configure(value, retryTarget)}
        resolution={resolution} resizeSupported={state?.capabilities.includes('resize') === true}
        resizeAvailable={owned && state?.capabilities.includes('resize') === true}
        onResize={(width, height) => void act(() => runtime.current!.resize(width, height))} />}
    />
    {error && !pauseNotice && error !== 'window_minimized' && phase !== 'closed' ? <div className={styles.notice} role="alert">{errorText}</div> : null}
    <div className={styles.surface} data-paused={phase !== 'viewing' || !running || undefined}>
      <div ref={canvas} className={styles.canvas} hidden={engine !== 'vnc'} />
      <video ref={video} className={`${styles.video} ${!fit ? styles.actual : ''}`} hidden={engine === 'vnc'}  tabIndex={0} muted playsInline aria-label={copy.desktop} />
      {popupNotice && phase === 'viewing' ? <div className={`${styles.notice} ${styles['popup-notice']}`} role="status">{popupNotice}</div> : null}
      {engine === 'rdp' && phase === 'viewing' ? <DesktopCursorOverlay cursor={cursor} video={video} source={runtime.current?.dimensions} owned={owned} fit={fit} /> : null}
      {phase !== 'viewing' || !running ? <div className={styles.overlay}>
        {waitingRoute ? <DesktopRouteWait client={client} session={session} changed={changed} copy={copy} zh={zh} container={getContainer} onFailureChange={setRouteFailed}
          key={JSON.stringify([client.connection.id, id, String(generation), session.hostKeyChallengeId])} onCancel={cancelStart} />
          : <RemoteConnectionPanel state={failed || targetError !== undefined ? 'failed' : busy ? 'busy' : targetFailed || cancelledHere ? 'idle' : 'paused'}
            title={status}
            message={targetError !== undefined ? desktopTargetError(targetError, engine, copy)
              : starting ? <DesktopProgress key={attempt} stage={stage} engine={engine} zh={zh} initial={phase === 'recovering' ? (zh ? '正在恢复画面' : 'Restoring the display') : engine === 'vnc' ? copy.vncConnectingHint : copy.connectingHint} />
              : failed ? errorText : undefined}
            details={failed ? <DesktopFailureDetails stage={lastStage.current ?? stage} zh={zh} path={client.controlPath ?? client.connection.stats?.path}
              mediaPath={mediaPath.current} elapsed={elapsed} code={errorCode} first={recovery.firstFailure} />
              : targetError ? <RemoteFailureDetails zh={zh} code={targetError} /> : null}>
            {!targetFailed && cancelledHere && <Button type="primary" onClick={manualRetry}>{copy.join}</Button>}
            {minimized && state?.window?.state === 'minimized' && windowManagementAvailable && (controlOccupied ? <p>{copy.controlConflict}</p>
              : <Button type="primary" loading={working} onClick={() => void act(() => runtime.current!.restoreMinimizedWindow())}>
                {holdsControl ? copy.restoreWindow : copy.acquireAndRestoreWindow}
              </Button>)}
            {starting && <Button onClick={cancelStart}>{copy.cancel}</Button>}
            {failed ? <>
              {error === 'desktop_startup_uncertain' && previousOperationId ? <Button type="primary" loading={working} onClick={() => void act(recheck)}>{copy.checkPrevious}</Button>
                : !desktopRetryAllowed(errorCode) ? null
                : error === 'desktop_vnc_exclusive_confirmation' || engine === 'vnc' && error !== 'desktop_vnc_target_timeout' && (runtime.current?.exclusiveVnc || lastView.current?.exclusive) ? <Popconfirm {...termousPopconfirmProps} title={copy.vncExclusive} okText={copy.joinAgain} cancelText={copy.cancel} onConfirm={manualRetry}><Button type="primary" disabled={working}>{copy.retry}</Button></Popconfirm>
                  : <Button type="primary" icon={<RotateCcw size={14} />} disabled={working} onClick={manualRetry}>{errorText === copy.authenticationFailed ? copy.verifyAgain : copy.retry}</Button>}
              {error === 'desktop_h264_unsupported' && <Button loading={working} onClick={() => void act(reconnectNative)}>{zh ? '以兼容模式重新连接' : 'Reconnect with native capabilities'}</Button>}
              {active && error === 'desktop_control_locked' && <Popconfirm {...termousPopconfirmProps} title={copy.replace} description={copy.replaceHint} onConfirm={replaceViewer}><Button>{copy.replace}</Button></Popconfirm>}
            </> : null}
          </RemoteConnectionPanel>}
      </div> : null}
    </div>
    <DesktopMediaStatusBar value={media} targetSize={state} copy={copy} zh={i18n.language?.startsWith('zh') ?? false} getContainer={getContainer} />
    <Modal getContainer={getContainer} open={active && !!challenge} title={<span className={styles.identity}><ShieldCheck size={18} />{challenge?.kind === 'ssh_certificate' ? 'SSH' : engine.toUpperCase()} · {certificate ? copy.challenge : copy.credentials}</span>} onCancel={() => answer(false)} mask={{ closable: false }} okText={certificate ? copy.once : copy.send} cancelText={copy.reject} onOk={() => answer(true)} destroyOnHidden>
      {certificate ? <div className={styles.certificate}><span>{copy.fingerprint}</span><code>{'fingerprint' in challenge ? challenge.fingerprint : ''}</code></div> : <div className={styles.credentials}>{challenge && 'fields' in challenge && challenge.fields.includes('username') ? <Input aria-label={copy.username} placeholder={copy.username} value={username} onChange={event => setUsername(event.target.value)} /> : null}<Input.Password aria-label={copy.password} placeholder={copy.password} value={password} onChange={event => setPassword(event.target.value)} autoComplete="off" /></div>}
    </Modal>
    <Modal getContainer={getContainer} open={owned && !!tool} title={tool === 'text' ? copy.keyboard : copy.clipboard} onCancel={() => setTool(undefined)} okText={copy.send} cancelText={copy.cancel} confirmLoading={working} okButtonProps={{ disabled: !owned }} onOk={sendText}>
      <div className={styles['tool-content']}>
        <p>{tool === 'clipboard' ? copy.clipboardHint : copy.keyboardHint}</p>
        <div className={styles['tool-actions']}>
          <span>{tool === 'clipboard' ? copy.clipboardContent : copy.text}</span>
          {tool === 'clipboard' ? <Button size="small" disabled={!owned || working} onClick={readClipboard}>{copy.receiveClipboard}</Button> : state?.capabilities.includes('ctrl_alt_del') ? <Button size="small" disabled={!owned || working} onClick={() => void act(() => runtime.current!.command('ctrl_alt_del'))}>Ctrl + Alt + Delete</Button> : null}
        </div>
        <Input.TextArea autoSize={{ minRows: 5, maxRows: 10 }} maxLength={tool === 'text' ? 4096 : 32768} disabled={working} showCount value={text} aria-label={copy.text} onChange={event => setText(event.target.value)} />
      </div>
    </Modal>
  </div></ConfigProvider>
}
