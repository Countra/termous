import { recoverableMediaFailure } from '@termous/remote-protocol/desktop'

const en = {
  routeUnavailable: 'Target session not ready',
  interrupted: 'Check your network and rejoin the desktop.',
  displayChanged: 'The desktop size changed. Rejoin to refresh the display.',
  compatibility: 'No common H.264 format. Try reconnecting in compatibility mode.',
  routeWaiting: 'Waiting for the target connection', routeVerification: 'Waiting for SSH host verification',
  routeChanged: 'The SSH host key changed. Verify it on the host device before reconnecting.',
  routeFailed: 'The SSH tunnel could not connect. Check the jump host and its credentials.',
  challengeChanged: 'This verification request has changed. Check the current request again.',
  challengeUnknown: 'The verification result is unknown. Check the target session before rejoining.',
  captureDenied: 'Allow screen capture on the host device.',
  captureFailed: 'Could not capture the screen. Check the display or window on the host.',
  vncTargetTimeout: 'The VNC host did not respond in time.',
  vncExclusive: 'Reconnecting in exclusive mode may disconnect other viewers.',
  startupUnknown: 'Could not confirm the previous connection. Check its status before rejoining.',
  vncTargetFailed: 'Could not connect to the VNC host.', rdpTargetFailed: 'Could not connect to the RDP host.',
  joinAgain: 'Rejoin desktop', checkPrevious: 'Check previous connection',
  desktopControls: 'Desktop controls', inputTools: 'Input tools', displayTools: 'Display tools', displayMode: 'Display mode',
  hostDesktop: 'Device desktop', viewOnlyWindow: 'View-only window', media: 'Desktop media', mediaDetails: 'Desktop connection details',
  picture: 'Picture size', latency: 'Round-trip latency', bitrate: 'Receive bitrate', framerate: 'Decoded frame rate', exitFullscreen: 'Exit full screen',
  connectingHint: 'Establishing a secure channel to the desktop.',
  vncConnectingHint: 'Preparing the VNC connection. The host view pauses when the handoff starts.',
  keyboardHint: 'Send text to the focused app on the remote desktop.', clipboardContent: 'Clipboard content',
  relayDisabled: 'Relay is not configured. Contact the service administrator.',
  workerUpdate: 'Update the RDP worker on the controlled device, then rejoin.',
  videoDeliveryFailed: 'The desktop could not send a complete picture. Check the host load and network, then rejoin.',
  videoEncodingFailed: 'The host could not encode the desktop picture. Check the host load and rejoin.',
  authenticationFailed: 'Desktop authentication failed or was cancelled. Check the credentials and server certificate.',
  firstFrameTimeout: 'The desktop connected but the first picture was not displayed in time. Check the host and rejoin.',
  videoPlaybackFailed: 'The picture could not be displayed. Rejoin to try again.',
  verifyAgain: 'Verify again',
  videoConfirmationFailed: 'Display confirmation timed out. Rejoin to try again.',
	videoConfigurationFailed: 'Desktop video settings could not be applied or restored. Rejoin to try again.',
	 hdrUnavailable: 'The host system cannot capture this HDR source.',
  restricted: 'Viewing this content is not authorized. Check desktop access on the host.',
  sessionPaused: 'Desktop sharing is paused', sessionLocked: 'Waiting for the host to unlock',
  busy: 'Desktop operations are busy. Try again shortly.',
  recovering: 'Recovering desktop connection',
  windowActivationDenied: 'The host system denied the request to bring the window to the foreground.',
  windowActionUnconfirmed: 'The window action could not be confirmed. Check the current window state.',
  windowMinimized: 'Window minimized',
  restoreWindow: 'Restore window',
  acquireAndRestoreWindow: 'Take control and restore',
  windowPaused: 'Window sharing paused until the desktop returns', switchTimeout: 'Desktop video recovery timed out. Rejoin to try again.', switchVersion: 'Update both devices to control the secure desktop.', switchCleanup: 'Desktop cleanup is incomplete. Input remains disabled.',
  iceInvalid: 'Desktop network configuration is invalid. Check the STUN/TURN settings.', iceUnavailable: 'Could not obtain desktop network configuration. Check the control connection and try again.', negotiationFailed: 'Desktop connection negotiation failed. Rejoin or update both devices.', networkFailed: 'The desktop channel could not connect. Check the network, firewall and relay settings.', targetFailed: 'The desktop picture is temporarily unavailable.', viewerFailed: 'The desktop viewer could not start. Update the controlling device and try again.', stale: 'This desktop attachment has expired. Rejoin to establish a new connection.',
  resize: 'Target resolution', receiveClipboard: 'Receive clipboard', local: 'Controlled locally', desktop: 'Remote desktop', watching: 'Viewing', control: 'You have control', other: 'Controlled on another device', connecting: 'Connecting desktop', failed: 'Desktop disconnected', join: 'Join desktop', replace: 'Replace remote viewer', replaceHint: 'This ends the current remote view. The target session stays open.', take: 'Take control', release: 'Release control', fit: 'Fit window', actual: 'Actual size', fullscreen: 'Full screen', keyboard: 'Keyboard', clipboard: 'Clipboard', send: 'Send', cancel: 'Cancel', retry: 'Rejoin', challenge: 'Verify server identity', fingerprint: 'SHA-256 fingerprint', once: 'Trust once', reject: 'Reject connection', credentials: 'Connection credentials', password: 'Password', username: 'Username', text: 'Text input', clipboardHint: 'Clipboard transfer is manual. Content is not synchronized automatically.', target: 'Target desktop', video: 'Desktop connection', uncertain: 'Input result is uncertain. The connection was closed to release pressed keys; the input will not be replayed.', unavailable: 'Desktop access is unavailable. Check authorization and update both devices.', conflict: 'Another remote viewer is active.', paused: 'Desktop viewing paused', controlConflict: 'Control is in use. Use Take control to take over.',
}
const zh: typeof en = {
  routeUnavailable: '目标会话未就绪',
  interrupted: '请检查网络后重新加入桌面。',
  displayChanged: '桌面尺寸已变化，请重新加入。',
  compatibility: '两端未找到共同支持的 H.264 格式，可尝试以兼容模式重新连接。',
  routeWaiting: '正在等待目标连接', routeVerification: '正在等待 SSH 主机身份验证',
  routeChanged: 'SSH 主机密钥已变化，请在被控设备上核对后重新连接。',
  routeFailed: '无法建立 SSH 隧道，请检查跳板机连接和登录凭据。',
  challengeChanged: '验证请求已变化，请重新核对。',
  challengeUnknown: '尚未确认验证结果，请先检查目标会话状态。',
  captureDenied: '请在被控设备上允许屏幕采集。',
  captureFailed: '被控设备暂时无法采集画面，请检查显示器或窗口状态。',
  vncTargetTimeout: '连接 VNC 主机超时，请检查目标主机及其网络。',
  vncExclusive: '独占模式重新连接可能会断开其他观看者。',
  startupUnknown: '尚未确认上次连接是否已关闭，请先核对状态。',
  vncTargetFailed: '无法连接 VNC 主机。', rdpTargetFailed: '无法连接 RDP 主机。',
  joinAgain: '确认重新连接', checkPrevious: '核对上次连接',
  desktopControls: '桌面控制', inputTools: '输入工具', displayTools: '显示工具', displayMode: '显示方式',
  hostDesktop: '设备桌面', viewOnlyWindow: '只读窗口', media: '桌面媒体', mediaDetails: '桌面连接详情',
  picture: '画面尺寸', latency: '往返延迟', bitrate: '接收码率', framerate: '解码帧率', exitFullscreen: '退出全屏',
  connectingHint: '正在与远端桌面建立安全通道。',
  vncConnectingHint: '正在准备 VNC 连接。交接开始时会暂停被控端画面。',
  keyboardHint: '将文本输入到远端当前焦点应用。', clipboardContent: '剪贴板内容',
  relayDisabled: '中继未配置，请联系服务管理员。',
  workerUpdate: '请更新被控设备的 RDP 执行端后重新加入。',
  videoDeliveryFailed: '桌面未能发送完整画面，请检查被控端负载和网络后重新加入。',
  videoEncodingFailed: '被控端未能编码桌面画面，请检查被控端负载后重新加入。',
  authenticationFailed: '桌面认证失败或已取消，请检查凭据及服务器证书。',
  firstFrameTimeout: '桌面已连接，首帧未能及时显示，请检查被控端后重新加入。',
  videoPlaybackFailed: '画面未能显示，请重新加入。',
  verifyAgain: '重新验证',
  videoConfirmationFailed: '等待画面显示超时，请重新加入。',
	videoConfigurationFailed: '无法应用或恢复画质设置，请重新加入。',
	 hdrUnavailable: '当前系统环境不支持此来源的 HDR 采集。',
  restricted: '此内容未获查看授权，请在被控端检查桌面权限。',
  sessionPaused: '桌面共享已暂停', sessionLocked: '等待被控设备解锁',
  busy: '桌面操作暂忙，请稍后重试。',
  recovering: '正在恢复桌面连接',
  windowActivationDenied: '被控端系统拒绝将目标窗口切到前台。',
  windowActionUnconfirmed: '窗口操作结果未获确认，请检查当前窗口状态。',
  windowMinimized: '窗口已最小化',
  restoreWindow: '还原窗口',
  acquireAndRestoreWindow: '获取控制权并还原',
  windowPaused: '窗口共享已暂停，返回普通桌面后恢复', switchTimeout: '桌面画面恢复超时，请重新加入。', switchVersion: '请更新双方客户端以控制安全桌面。', switchCleanup: '桌面资源清理未完成，输入已禁用。',
  iceInvalid: '桌面网络配置无效，请检查 STUN/TURN 设置。', iceUnavailable: '无法获取桌面网络配置，请检查远控连接后重试。', negotiationFailed: '桌面连接协商失败，请重新加入或更新双方客户端。', networkFailed: '桌面通道未能连通，请检查网络、防火墙和中继配置。', targetFailed: '画面暂时不可用，请稍后重试。', viewerFailed: '桌面显示组件启动失败，请更新控制端后重试。', stale: '当前桌面附着已失效，请重新加入。',
  resize: '目标分辨率', receiveClipboard: '接收远端剪贴板', local: '由本机控制', desktop: '远程桌面', watching: '正在观看', control: '当前由你控制', other: '由其他设备控制', connecting: '正在连接桌面', failed: '桌面连接已断开', join: '加入桌面', replace: '接替远端连接', replaceHint: '将结束当前远端观看，目标会话继续保留。', take: '接管控制', release: '释放控制', fit: '适应窗口', actual: '原始比例', fullscreen: '全屏', keyboard: '键盘', clipboard: '剪贴板', send: '发送', cancel: '取消', retry: '重新加入', challenge: '确认服务器身份', fingerprint: 'SHA-256 指纹', once: '本次信任', reject: '拒绝连接', credentials: '连接凭据', password: '密码', username: '用户名', text: '输入文本', clipboardHint: '手动发送或接收剪贴板内容，不自动同步系统剪贴板。', target: '目标桌面', video: '桌面连接', uncertain: '输入结果尚未确认，连接已关闭以释放按键；不会自动重放操作。', unavailable: '桌面访问不可用，请检查授权并确认双方版本支持此功能。', conflict: '当前已有远端观看连接。', paused: '桌面观看已暂停', controlConflict: '控制权已被占用，可显式接管。',
}
export function desktopCopy(chinese: boolean) { return chinese ? zh : en }
export type DesktopCopy = typeof en

const accessDenied = [
  'desktop_access_restricted', 'desktop_access_denied', 'desktop_capture_permission_denied', 'remote_permission_denied',
  'remote_permission_expired', 'remote_lease_expired', 'remote_desktop_attach_unauthorized', 'remote_resource_forbidden', 'remote_host_desktop_forbidden', 'remote_forbidden', 'remote_host_disabled',
]

export function desktopRetryAllowed(code: string) {
  return !code.includes('uncertain') && !accessDenied.includes(code) &&
    !['remote_host_key_changed', 'desktop_capture_cleanup_pending', 'desktop_cleanup_failed'].includes(code)
}

// 会话清单沿用 Core 的大写应用错误码，观看请求使用小写协议错误码。
export function desktopTargetError(raw: string, engine: string, copy: DesktopCopy) {
  const code = raw.toLowerCase()
  if (['ssh_auth_failed', 'ssh_connect_failed', 'ssh_access_profile_not_found'].includes(code)) return copy.routeFailed
  if (['remote_desktop_credential_not_found', 'remote_desktop_credential_invalid'].includes(code)) return copy.authenticationFailed
  if (code === 'remote_desktop_reattach_timeout') return copy.stale
  if (!code || code === 'remote_desktop_target_connect_failed') {
    if (engine === 'rdp') return copy.rdpTargetFailed
    if (engine === 'vnc') return copy.vncTargetFailed
  }
  return desktopErrorText(code, copy)
}

export function desktopFailureTitle(code: string, engine: string, zh: boolean) {
  if (['desktop_video_decode_timeout', 'desktop_video_startup_timeout', 'desktop_first_frame_timeout',
    'desktop_invalid_track', 'desktop_video_playback_failed', 'desktop_renderer_failed'].includes(code)) {
    return zh ? '画面未能显示' : 'Could not display the desktop'
  }
  if (['desktop_video_delivery_timeout', 'desktop_video_encoding_failed', 'desktop_video_configuration_failed'].includes(code)) {
    return zh ? '画面传输失败' : 'Video delivery failed'
  }
  if (['desktop_vnc_target_failed', 'desktop_vnc_target_timeout', 'rdp_target_failed', 'desktop_target_failed',
    'remote_desktop_target_connect_failed', 'desktop_prepare_timeout', 'desktop_target_unavailable'].includes(code)) {
    if (engine === 'rdp') return zh ? 'RDP 目标连接失败' : 'Could not connect to the RDP host'
    if (engine === 'vnc') return zh ? 'VNC 目标连接失败' : 'Could not connect to the VNC host'
    return zh ? '设备桌面未就绪' : 'Desktop not ready'
  }
  if (['desktop_network_failed', 'desktop_connection_failed', 'desktop_connection_timeout', 'desktop_channel_timeout',
    'desktop_negotiation_timeout', 'desktop_ice_invalid', 'desktop_ice_unavailable'].includes(code)) {
    return zh ? '画面连接未建立' : 'Display connection failed'
  }
  if (recoverableMediaFailure(code)) return zh ? '画面连接已中断' : 'Display connection interrupted'
  if (accessDenied.includes(code)) {
    return zh ? '桌面访问受限' : 'Desktop access restricted'
  }
  if (code === 'desktop_startup_uncertain' || code === 'remote_operation_uncertain') return zh ? '连接状态待确认' : 'Connection status unknown'
  if (['desktop_authentication_failed', 'desktop_authentication_cancelled', 'desktop_certificate_invalid', 'desktop_certificate_rejected'].includes(code)) return zh ? '身份验证未通过' : 'Authentication failed'
  if (code === 'desktop_vnc_exclusive_confirmation') return zh ? '需要确认连接' : 'Confirmation required'
  return zh ? '桌面暂不可用' : 'Desktop unavailable'
}

export function desktopErrorText(code: string, copy: typeof en): string {
  if (code === 'desktop_capture_permission_denied') return copy.captureDenied
  if (code === 'remote_host_key_changed') return copy.routeChanged
  if (code === 'remote_challenge_changed') return copy.challengeChanged
  if (code === 'desktop_verification_uncertain') return copy.challengeUnknown
  if (code === 'desktop_capture_temporary' || code === 'desktop_no_new_frame') return copy.captureFailed
  if (code === 'desktop_vnc_target_timeout') return copy.vncTargetTimeout
  if (code === 'desktop_vnc_exclusive_confirmation') return copy.vncExclusive
  if (code === 'desktop_startup_uncertain' || code === 'remote_operation_uncertain') return copy.startupUnknown
  if (code === 'desktop_display_changed') return copy.displayChanged
  if (code === 'desktop_h264_unsupported') return copy.compatibility
  if (recoverableMediaFailure(code)) return copy.interrupted
  if (code === 'desktop_vnc_target_failed') return copy.vncTargetFailed
  if (code === 'rdp_target_failed') return copy.rdpTargetFailed
  if (code === 'rdp_video_worker_unsupported') return copy.workerUpdate
  if (code === 'desktop_video_delivery_timeout') return copy.videoDeliveryFailed
  if (code === 'desktop_video_startup_timeout' || code === 'desktop_first_frame_timeout') return copy.firstFrameTimeout
  if (['desktop_authentication_failed', 'desktop_authentication_cancelled', 'desktop_certificate_invalid', 'desktop_certificate_rejected'].includes(code)) return copy.authenticationFailed
  if (accessDenied.includes(code)) return copy.restricted
  if (code === 'desktop_stream_recovery_timeout') return copy.switchTimeout
  if (code === 'desktop_continuity_unsupported' || code === 'desktop_presentation_receipt_unsupported') return copy.switchVersion
  if (code === 'desktop_capture_cleanup_pending' || code === 'desktop_cleanup_uncertain' || code === 'desktop_cleanup_failed') return copy.switchCleanup
  if (code === 'desktop_window_paused') return copy.windowPaused
  if (code === 'desktop_session_paused') return copy.sessionPaused
  if (code === 'desktop_session_locked') return copy.sessionLocked
  if (code === 'window_minimized') return copy.windowMinimized
  if (code === 'window_activation_denied') return copy.windowActivationDenied
  if (['window_state_unconfirmed', 'window_activation_unconfirmed', 'window_state_request_rejected', 'window_followup_not_dispatched', 'window_source_changed_after_dispatch'].includes(code)) return copy.windowActionUnconfirmed
  if (code === 'desktop_video_decode_timeout') return copy.videoConfirmationFailed
  if (code === 'desktop_video_encoding_failed') return copy.videoEncodingFailed
  if (['desktop_video_configuration_failed', 'rdp_video_reconfigure_failed'].includes(code)) return copy.videoConfigurationFailed
  if (code === 'desktop_capture_hdr_unavailable') return copy.hdrUnavailable
  if (code === 'desktop_busy') return copy.busy
  if (code.includes('uncertain')) return copy.uncertain
  if (code === 'desktop_control_locked') return copy.controlConflict
  if (code.includes('unsupported')) return copy.unavailable
  if (code === 'remote_relay_disabled') return copy.relayDisabled
  if (code === 'desktop_ice_invalid') return copy.iceInvalid
  if (code === 'desktop_ice_unavailable') return copy.iceUnavailable
  if (['desktop_negotiation_timeout', 'desktop_ice_ack_invalid', 'desktop_ice_candidate_invalid', 'desktop_ice_capacity', 'desktop_peer_failed', 'desktop_offer_failed', 'desktop_signaling_failed', 'desktop_answer_failed', 'desktop_invalid_sdp'].includes(code)) return copy.negotiationFailed
  if (['desktop_network_failed', 'desktop_ice_signaling_failed', 'desktop_ice_ack_timeout', 'desktop_ice_candidate_failed', 'desktop_connection_timeout', 'desktop_connection_failed', 'desktop_channel_timeout'].includes(code)) return copy.networkFailed
  if (['desktop_not_ready', 'desktop_target_failed', 'desktop_source_closed', 'desktop_prepare_timeout'].includes(code)) return copy.targetFailed
  if (code === 'desktop_invalid_track' || code === 'desktop_video_playback_failed' || code === 'desktop_renderer_failed') return copy.videoPlaybackFailed
  if (code === 'desktop_viewer_failed') return copy.viewerFailed
  if (code.includes('stale')) return copy.stale
  return copy.failed
}
