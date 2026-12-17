import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Tooltip, type GetRef } from 'antd'
import { CircleAlert, Keyboard, LockKeyhole, RefreshCw, Undo2, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { RemoteClient, type ControlLease, type Session } from '#entities/remote-control'
import type { AppTheme } from '#common/contracts'
import { PanelToggleButton, TerminalInputControlButton, TerminalInputStatus } from '#shared/ui'
import { TerminalInput, type SnippetInputAction } from '../model/terminalInput'
import { TerminalOutput } from '../model/terminalOutput'
import { remoteErrorText, type RemoteCopy } from '../model/copy'
import styles from './RemoteTerminal.module.scss'
import { RemoteFeedback, RemoteFeedbackStack } from './RemoteFeedback'
import { RemoteTerminalTools, type TerminalTool, type ObservationTools } from './RemoteTerminalTools'

interface Props {
  onQuote?: (text: string) => void
  client: RemoteClient; session: Session; copy: RemoteCopy; theme: AppTheme
  observation?: ObservationTools
  notesAvailable?: boolean; inventoryRevision?: bigint
  snippetsAvailable?: boolean
  librarySlot?: { host: HTMLElement; toggle: HTMLElement; width: number }
}

export function RemoteTerminal({ client, session, copy, theme, onQuote, observation, notesAvailable = true, inventoryRevision, snippetsAvailable = false, librarySlot }: Props) {
  const { t } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const input = useRef<TerminalInput | null>(null)
  const terminal = useRef<Terminal | null>(null)
  const syncViewport = useRef<(() => void) | undefined>(undefined)
  const lease = useRef<ControlLease | undefined>(undefined)
  const controlRead = useRef(0)
  const lifetime = useRef<object | undefined>(undefined)
  const stream = useRef('')
  const notesGranted = Boolean(librarySlot) && notesAvailable && client.connection.capabilities?.includes('notes-v1') === true
  const snippetsGranted = Boolean(librarySlot) && snippetsAvailable
  const libraryAccess = useRef({ notes: notesGranted, snippets: snippetsGranted })
  libraryAccess.current = { notes: notesGranted, snippets: snippetsGranted }
  const [control, setControl] = useState<ControlLease>()
  const [uncertain, setUncertain] = useState(false)
  const [gap, setGap] = useState(false)
  const [bracketedPaste, setBracketedPaste] = useState(false)
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState<'connecting' | 'ready' | 'ended'>('connecting')
  const [toolsOpen, setToolsOpen] = useState(false)
  const [selectedTool, setSelectedTool] = useState<TerminalTool>('notes')
  const toolsId = useId()
  const toolsToggle = useRef<GetRef<typeof Button>>(null)
  const focusAfterClose = useRef<(() => void) | undefined>(undefined)
  const observed = librarySlot ? observation : undefined
  const firstObservation = observed?.system ? 'system' : observed?.monitor ? 'monitor' : observed?.processes ? 'processes' : undefined
  const toolsAvailable = notesGranted || snippetsGranted || Boolean(firstObservation)
  const toolsVisible = toolsOpen && toolsAvailable
  const ready = phase === 'ready'
  const controlled = control?.ownerDeviceId === client.connection.scope.controller_id && !control?.blockedBy

  useEffect(() => { if (!toolsAvailable) setToolsOpen(false) }, [toolsAvailable])
  useLayoutEffect(() => {
    if (toolsVisible) return
    const focus = focusAfterClose.current
    focusAfterClose.current = undefined
    if (!focus) return
    // 等会话区恢复交互后再聚焦，避免按钮提示在 React 提交期间触发同步更新。
    const frame = requestAnimationFrame(focus)
    return () => cancelAnimationFrame(frame)
  }, [toolsVisible])

  function closeTools(focus: () => void) {
    focusAfterClose.current = focus
    setToolsOpen(false)
  }

  function hideTools() {
    closeTools(() => toolsToggle.current?.focus({ preventScroll: true }))
  }

  const applyControl = (value: ControlLease) => {
    const previous = lease.current
    if (previous && value.generation < previous.generation) return
    lease.current = value
    setControl(value)
    const enabled = value.ownerDeviceId === client.connection.scope.controller_id && !value.blockedBy
    input.current?.update(value.generation, value.acceptedSequence, enabled, value.uncertain)
    syncViewport.current?.()
  }

  const act = async (action: string) => {
    const current = lifetime.current
    if (!current || busy) return
    const read = ++controlRead.current
    setBusy(true); setError(undefined)
    try {
      const result = await client.request({ operation: { case: 'session', value: { sessionId: session.id, generation: session.generation, action, controlGeneration: action === 'control_acquire' ? 0n : lease.current?.generation ?? 0n } } })
      if (lifetime.current !== current) {
        // 关闭视图可能先于授予回执；按旧代次释放，不能让无人使用的输入权继续续租。
        if (action === 'control_acquire' && result.result.case === 'control' && result.result.value.ownerDeviceId === client.connection.scope.controller_id) {
          await client.request({ operation: { case: 'session', value: { sessionId: session.id, generation: session.generation, action: 'control_release', controlGeneration: result.result.value.generation } } })
        }
        return
      }
      if (read === controlRead.current && result.result.case === 'control') applyControl(result.result.value)
    } catch (reason) {
      if (lifetime.current === current) setError(reason)
      else if (action === 'control_acquire') console.warn('[termous:remote] 视图退出后的输入权回收未确认，将由连接关闭或租约到期收回')
    } finally { if (lifetime.current === current) setBusy(false) }
  }

  useEffect(() => {
    const element = container.current
    if (!element) return
    const current = {}
    lifetime.current = undefined
    lease.current = undefined
    setControl(undefined); setUncertain(false); setGap(false); setPhase('connecting'); setError(undefined); setBusy(false); setBracketedPaste(false)
    let active = true
    let outputEnded = false
    let unstream: (() => void) | undefined
    let activeStream = ''
    let lastSequence = 0n
    let pasteMode = false
    const term = new Terminal({ cursorBlink: true, fontSize: 14, fontFamily: '"Cascadia Code", "SFMono-Regular", Consolas, monospace', scrollback: 5000, disableStdin: true, allowProposedApi: false, theme: { background: theme === 'dark' ? '#0f1116' : '#f4f5f7', foreground: theme === 'dark' ? '#e4e9f1' : '#202734' } })
    term.attachCustomKeyEventHandler(event => {
      // 只读或输入冻结时，Tab 可以返回终端工具栏。
      return !(term.options.disableStdin && event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey)
    })
    const fit = new FitAddon()
    term.loadAddon(fit); term.open(element); fit.fit(); terminal.current = term
    let lastSize: { controlGeneration: bigint; columns: number; rows: number } | undefined
    let viewportError: unknown
    const requestViewportSize = () => {
      const control = lease.current
      if (!active || outputEnded || !control || control.ownerDeviceId !== client.connection.scope.controller_id || control.blockedBy) {
        lastSize = undefined
        return
      }
      if (!element.clientWidth || !element.clientHeight) return
      const size = { controlGeneration: control.generation, columns: term.cols, rows: term.rows }
      if (lastSize?.controlGeneration === size.controlGeneration && lastSize.columns === size.columns && lastSize.rows === size.rows) return
      lastSize = size
      void client.request({ operation: { case: 'session', value: { sessionId: session.id, generation: session.generation,
        action: 'resize', ...size } } }).then(() => {
        if (lastSize !== size || !active || outputEnded || viewportError === undefined) return
        const resolved = viewportError
        viewportError = undefined
        setError((current: unknown) => current === resolved ? undefined : current)
      }).catch(reason => {
        if (lastSize !== size || !active || outputEnded) return
        // 失败的尺寸仍需同步，下次布局或输入状态刷新时可以补发。
        lastSize = undefined
        viewportError = reason
        setError(reason)
      })
    }
    syncViewport.current = requestViewportSize
    // 远端输出不得触发剪贴板或外部导航；终端仅按文本展示超链接。
    const clipboard = term.parser.registerOscHandler(52, () => true)
    const links = term.parser.registerOscHandler(8, () => true)
    const writer = new TerminalInput(async (data, generation, sequence, snippetAction) => {
      await client.send({
        streamId: activeStream, kind: snippetAction ? 'terminal_snippet' : 'terminal_input', data,
        controlGeneration: generation, sequence, snippetAction,
      })
    }, frozen => { if (active) { setUncertain(frozen); term.options.disableStdin = frozen || lease.current?.ownerDeviceId !== client.connection.scope.controller_id || Boolean(lease.current?.blockedBy) } })
    input.current = writer
    const finishOutput = () => {
      outputEnded = true; lifetime.current = undefined; lease.current = undefined
      stream.current = ''
      setControl(undefined); setBusy(false); setPhase('ended'); writer.dispose(); term.options.disableStdin = true
    }
    const output = new TerminalOutput((data, done) => term.write(data, () => {
      const currentPasteMode = term.modes?.bracketedPasteMode === true
      if (active && !outputEnded && currentPasteMode !== pasteMode) {
        pasteMode = currentPasteMode
        setBracketedPaste(pasteMode)
      }
      done()
    }), bytes => client.send({ streamId: activeStream, kind: 'credit', credit: BigInt(bytes) }), reason => {
      if (!active) return
      finishOutput(); setError(reason)
      unstream?.()
      void client.request({ operation: { case: 'session', value: { action: 'detach', sessionId: session.id, generation: session.generation, streamId: activeStream } } }).catch(error => { if (active) setError(error) })
    })
    const typing = term.onData(text => writer.push(new TextEncoder().encode(text)))
    let resizeTimer: ReturnType<typeof setTimeout>
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (!active || outputEnded || !element.clientWidth || !element.clientHeight) return
        fit.fit()
        requestViewportSize()
      }, 120)
    })
    observer.observe(element)
    const readControl = async () => {
      const read = ++controlRead.current
      try {
        const state = await client.request({ operation: { case: 'session', value: { action: 'control_status', sessionId: session.id, generation: session.generation } } })
        if (active && !outputEnded && read === controlRead.current && state.result.case === 'control') applyControl(state.result.value)
      } catch (reason) { if (active && !outputEnded && read === controlRead.current) setError(reason) }
    }
    const unlisten = client.onEvent(event => {
      if (!active || outputEnded) return
      if (event.value.case === 'attachment' && event.value.value.streamId === activeStream && event.value.value.gap) setGap(true)
      if (lifetime.current === current && event.value.case === 'session' && event.value.value.id === session.id) {
        const snapshot = event.value.value.control
        if (snapshot?.generation && snapshot.generation < (lease.current?.generation ?? 0n)) return
        if (event.type === 'input_rejected') {
          const code = event.value.value.errorCode.toLowerCase()
          const rejection = code === 'remote_snippet_terminal_not_ready' ? 'terminalNotReady'
            : code === 'remote_snippet_paste_unavailable' ? 'pasteUnavailable'
              : ['remote_snippet_too_long', 'validation_error', 'remote_resource_forbidden'].includes(code) ? 'rejected' : undefined
          controlRead.current++
          if (!rejection || !snapshot || snapshot.uncertain || snapshot.blockedBy ||
            snapshot.ownerDeviceId !== client.connection.scope.controller_id ||
            !writer.rejectSnippet(snapshot.generation, snapshot.acceptedSequence, rejection)) {
            writer.freeze()
            setError({ code })
          }
          if (snapshot) applyControl(snapshot)
        } else if (snapshot) {
          const owner = snapshot.ownerDeviceId
          if (owner === client.connection.scope.controller_id && owner === lease.current?.ownerDeviceId &&
            snapshot.generation === lease.current.generation && !snapshot.blockedBy) return
          // 输入锁广播只有所有者信息，解锁时可能携带零代次。先停写，再取完整状态核对序号及不确定标志。
          applyControl({...snapshot, ownerDeviceId: owner === client.connection.scope.controller_id ? '' : owner,
            generation: snapshot.generation || lease.current?.generation || 0n})
          void readControl()
        }
      }
    })
    void (async () => {
      const response = await client.request({ operation: { case: 'session', value: { action: 'attach', sessionId: session.id, generation: session.generation } } })
      if (response.result.case !== 'attachment') throw new Error('remote_attachment_invalid')
      const attachment = response.result.value
      activeStream = attachment.streamId
      if (!active) { await client.request({ operation: { case: 'session', value: { action: 'detach', sessionId: session.id, generation: session.generation, streamId: activeStream } } }); return }
      setGap(Boolean(attachment.gap))
      unstream = client.stream(activeStream, async frame => {
        if (!active || outputEnded) return
        if (frame.kind === 'ack') { writer.acknowledge(frame.controlGeneration, frame.sequence); return }
        if (frame.kind !== 'terminal_output') return
        if (frame.sequence <= lastSequence) return
        if (frame.sequence !== lastSequence + 1n) setGap(true)
        lastSequence = frame.sequence
        if (frame.end) { finishOutput(); output.dispose(); return }
        await output.consume(frame.data)
      })
      if (!await output.start() || !active || outputEnded) return
      stream.current = activeStream
      lifetime.current = current
      setPhase('ready')
      await readControl()
    })().catch(reason => {
      if (active && !outputEnded) {
        finishOutput()
        output.dispose()
        setError(reason)
      }
    })
    return () => {
      if (lifetime.current === current) lifetime.current = undefined
      stream.current = ''
      syncViewport.current = undefined
      active = false; clearTimeout(resizeTimer); observer.disconnect(); typing.dispose(); clipboard.dispose(); links.dispose(); unstream?.(); unlisten(); output.dispose(); writer.dispose(); term.dispose(); terminal.current = null; input.current = null
      if (activeStream) void client.request({ operation: { case: 'session', value: { action: 'detach', sessionId: session.id, generation: session.generation, streamId: activeStream } } }).catch(() => { console.warn('[termous:remote] 视图释放未确认，输入权将由连接关闭或租约到期收回') })
    }
    // 每个附着独立持有输出与输入队列；主题更新在下方执行，不重建 SSH 会话。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, session.id, session.generation])

  useEffect(() => { if (terminal.current) terminal.current.options.theme = { background: theme === 'dark' ? '#0f1116' : '#f4f5f7', foreground: theme === 'dark' ? '#e4e9f1' : '#202734' } }, [theme])

  const noteBinding = () => {
    const current = lease.current
    if (!libraryAccess.current.notes || !lifetime.current || !current || current.ownerDeviceId !== client.connection.scope.controller_id || current.blockedBy ||
      !terminal.current || terminal.current.options.disableStdin) return
    return [client.connection.id, client.connection.scope.generation, session.id, session.generation, current.generation].join(':')
  }
  const snippetBinding = (checkStdin = true) => {
    const current = lease.current
    if (!libraryAccess.current.snippets || !lifetime.current || !stream.current || !current ||
      current.ownerDeviceId !== client.connection.scope.controller_id || current.blockedBy ||
      !terminal.current || checkStdin && terminal.current.options.disableStdin) return
    return [client.connection.id, client.connection.scope.generation, session.id, session.generation, stream.current, current.generation].join(':')
  }
  const sendSnippet = async (text: string, action: SnippetInputAction, binding: string) => {
    if (!input.current || snippetBinding() !== binding) return 'inactive' as const
    if (action === 'paste' && !terminal.current?.modes?.bracketedPasteMode) return 'pasteUnavailable' as const
    const receipt = await input.current.pushSnippet(new TextEncoder().encode(text), action)
    if (receipt.status !== 'unconfirmed' || snippetBinding(false) !== binding) return receipt.status
    const read = ++controlRead.current
    try {
      const response = await client.request({ operation: { case: 'session', value: { sessionId: session.id,
        generation: session.generation, action: 'control_status' } } })
      if (response.result.case === 'control' && read === controlRead.current && snippetBinding(false) === binding) {
        const current = response.result.value
        applyControl(current)
        // 仅以同一输入租约的接收序号对账，确认缺失时保留待确认状态。
        if (current.generation === receipt.generation && current.acceptedSequence >= receipt.sequence && !current.uncertain) return 'sent' as const
      }
    } catch (reason) {
      if (snippetBinding(false) === binding) setError(reason)
    }
    return receipt.status
  }

  let inputStatus: Parameters<typeof TerminalInputStatus>[0]
  if (phase === 'connecting') inputStatus = { icon: Keyboard, label: copy.connecting }
  else if (phase === 'ended') inputStatus = { icon: WifiOff, label: copy.disconnected }
  else if (uncertain) inputStatus = { icon: CircleAlert, label: copy.inputUnconfirmed, tone: 'attention' }
  else if (controlled) inputStatus = { icon: Keyboard, label: copy.controlling, tone: 'active' }
  else inputStatus = { icon: LockKeyhole, label: copy.readOnly, title: copy.inputHint }

  const selectedAvailable = selectedTool === 'notes' ? notesGranted : selectedTool === 'snippets' ? snippetsGranted : observed?.[selectedTool]
  const tool: TerminalTool = selectedAvailable ? selectedTool : notesGranted ? 'notes' : firstObservation ?? 'snippets'
  const toggleLabel = toolsVisible ? copy.hideTerminalTools : copy.showTerminalTools
  const toolNames = [notesGranted && copy.notes, observed?.system && t('workbench.detailsTabs.systemInfo'),
    observed?.monitor && t('workbench.detailsTabs.systemMonitor'), observed?.processes && t('workbench.detailsTabs.processes'),
    snippetsGranted && t('snippets.title')].filter(Boolean).join(' / ')
  const canSend = controlled && ready && !uncertain

  return <div className={styles.terminal}>
    <div className={styles.toolbar}>
      <TerminalInputStatus {...inputStatus} />
      <div className={styles.actions}>
        {onQuote && <Button size="small" onClick={() => {
          const text = terminal.current?.getSelection()
          if (text?.trim()) onQuote(text)
        }}>{copy.quoteAgent}</Button>}
        <TerminalInputControlButton
          emphasized={!controlled}
          icon={controlled ? <Undo2 size={14} aria-hidden="true" /> : <Keyboard size={14} aria-hidden="true" />}
          loading={busy}
          disabled={!ready}
          onClick={() => void act(controlled ? 'control_release' : 'control_acquire')}
        >
          {controlled ? copy.releaseControl : copy.takeControl}
        </TerminalInputControlButton>
        <Tooltip title={copy.inputStatus}>
          <Button type="text" size="small" disabled={!ready} icon={<RefreshCw size={14} />} aria-label={copy.inputStatus} onClick={() => void act('control_status')} />
        </Tooltip>
      </div>
    </div>
    <div ref={container} className={styles.viewport} />
    <RemoteFeedbackStack>
      {error ? <RemoteFeedback message={remoteErrorText(copy, error)} closeLabel={copy.close} onClose={() => setError(undefined)} /> : null}
      {gap ? <RemoteFeedback tone="info" message={copy.gap} closeLabel={copy.close} onClose={() => setGap(false)} /> : null}
      {uncertain && ready ? <RemoteFeedback message={copy.inputUncertain} action={<Button size="small" loading={busy} onClick={() => void act('control_status')}>{copy.inputStatus}</Button>} /> : null}
    </RemoteFeedbackStack>
    {toolsAvailable && librarySlot && createPortal(
      <Tooltip title={`${toggleLabel} · ${toolNames}`} trigger={['hover', 'focus']}>
        <PanelToggleButton ref={toolsToggle} side="right" expanded={toolsVisible} aria-label={toggleLabel}
          aria-controls={toolsId} onClick={() => toolsVisible ? hideTools() : setToolsOpen(true)} />
      </Tooltip>, librarySlot.toggle)}
    {toolsAvailable && librarySlot && createPortal(<RemoteTerminalTools observation={observed} id={toolsId} client={client} copy={copy} width={librarySlot.width}
      expanded={toolsVisible}
      selected={tool} select={setSelectedTool} close={hideTools}
      scope={[client.connection.id, client.connection.scope.generation, session.id, session.generation, inventoryRevision].join(':')}
      snippetLease={controlled ? String(control?.generation) : 'read-only'}
      notes={notesGranted ? { capture: noteBinding, onInsert: canSend ? (text, binding) => {
        if (noteBinding() !== binding || !input.current) return false
        const result = input.current.tryPush(new TextEncoder().encode(text))
        if (result === true) closeTools(() => { if (noteBinding() === binding) terminal.current?.focus() })
        return result
      } : undefined } : undefined}
      snippets={snippetsGranted ? { name: session.name || copy.terminal, available: canSend, canPaste: bracketedPaste && !gap,
        capture: snippetBinding, send: sendSnippet, onSent: binding => {
          closeTools(() => { if (snippetBinding() === binding) terminal.current?.focus() })
        } } : undefined} />, librarySlot.host)}
  </div>
}
