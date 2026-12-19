const en = {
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
  firstFrameTimeout: 'The desktop connected but no picture arrived. Check the host and rejoin.',
	videoConfirmationFailed: 'The desktop picture could not be confirmed. Rejoin to try again.',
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
  iceInvalid: 'Desktop network configuration is invalid. Check the STUN/TURN settings.', iceUnavailable: 'Could not obtain desktop network configuration. Check the control connection and try again.', negotiationFailed: 'Desktop connection negotiation failed. Rejoin or update both devices.', networkFailed: 'The desktop channel could not connect. Check the network, firewall and relay settings.', targetFailed: 'The target desktop is not ready. Check its connection status on the host.', viewerFailed: 'The desktop viewer could not start. Update the controlling device and try again.', stale: 'This desktop attachment has expired. Rejoin to establish a new connection.',
  resize: 'Target resolution', receiveClipboard: 'Receive clipboard', local: 'Controlled locally', desktop: 'Remote desktop', watching: 'Viewing', control: 'You have control', other: 'Controlled on another device', connecting: 'Connecting desktop', failed: 'Desktop disconnected', join: 'Join desktop', replace: 'Replace remote viewer', replaceHint: 'This ends the current remote view. The target session stays open.', take: 'Take control', release: 'Release control', fit: 'Fit window', actual: 'Actual size', fullscreen: 'Full screen', keyboard: 'Keyboard', clipboard: 'Clipboard', send: 'Send', cancel: 'Cancel', retry: 'Rejoin', challenge: 'Verify server identity', fingerprint: 'SHA-256 fingerprint', once: 'Trust once', reject: 'Reject connection', credentials: 'Connection credentials', password: 'Password', username: 'Username', text: 'Text input', clipboardHint: 'Clipboard transfer is manual. Content is not synchronized automatically.', target: 'Target desktop', video: 'Desktop connection', uncertain: 'Input result is uncertain. The connection was closed to release pressed keys; the input will not be replayed.', unavailable: 'Desktop access is unavailable. Check authorization and update both devices.', conflict: 'Another remote viewer is active.', paused: 'Desktop viewing paused', controlConflict: 'Control is in use. Use Take control to take over.',
}
const zh: typeof en = {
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
  firstFrameTimeout: '桌面已连接，但未收到画面，请检查被控端后重新加入。',
	videoConfirmationFailed: '桌面画面未能确认，请重新加入。',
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
  iceInvalid: '桌面网络配置无效，请检查 STUN/TURN 设置。', iceUnavailable: '无法获取桌面网络配置，请检查远控连接后重试。', negotiationFailed: '桌面连接协商失败，请重新加入或更新双方客户端。', networkFailed: '桌面通道未能连通，请检查网络、防火墙和中继配置。', targetFailed: '目标桌面尚未就绪，请在被控端检查连接状态。', viewerFailed: '桌面显示组件启动失败，请更新控制端后重试。', stale: '当前桌面附着已失效，请重新加入。',
  resize: '目标分辨率', receiveClipboard: '接收远端剪贴板', local: '由本机控制', desktop: '远程桌面', watching: '正在观看', control: '当前由你控制', other: '由其他设备控制', connecting: '正在连接桌面', failed: '桌面连接已断开', join: '加入桌面', replace: '接替远端连接', replaceHint: '将结束当前远端观看，目标会话继续保留。', take: '接管控制', release: '释放控制', fit: '适应窗口', actual: '原始比例', fullscreen: '全屏', keyboard: '键盘', clipboard: '剪贴板', send: '发送', cancel: '取消', retry: '重新加入', challenge: '确认服务器身份', fingerprint: 'SHA-256 指纹', once: '本次信任', reject: '拒绝连接', credentials: '连接凭据', password: '密码', username: '用户名', text: '输入文本', clipboardHint: '手动发送或接收剪贴板内容，不自动同步系统剪贴板。', target: '目标桌面', video: '桌面连接', uncertain: '输入结果尚未确认，连接已关闭以释放按键；不会自动重放操作。', unavailable: '桌面访问不可用，请检查授权并确认双方版本支持此功能。', conflict: '当前已有远端观看连接。', paused: '桌面观看已暂停', controlConflict: '控制权已被占用，可显式接管。',
}
export function desktopCopy(chinese: boolean) { return chinese ? zh : en }
export type DesktopCopy = typeof en

export function desktopErrorText(code: string, copy: typeof en): string {
  if (code === 'rdp_video_worker_unsupported') return copy.workerUpdate
  if (code === 'desktop_video_delivery_timeout') return copy.videoDeliveryFailed
  if (code === 'desktop_video_startup_timeout') return copy.firstFrameTimeout
  if (['desktop_authentication_failed', 'desktop_authentication_cancelled', 'desktop_certificate_invalid', 'desktop_certificate_rejected'].includes(code)) return copy.authenticationFailed
  if (code === 'desktop_first_frame_timeout') return copy.firstFrameTimeout
  if (code === 'desktop_access_restricted' || code === 'desktop_access_denied') return copy.restricted
  if (code === 'desktop_stream_recovery_timeout') return copy.switchTimeout
  if (code === 'desktop_continuity_unsupported' || code === 'desktop_presentation_receipt_unsupported') return copy.switchVersion
  if (code === 'desktop_capture_cleanup_pending') return copy.switchCleanup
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
  if (['desktop_network_failed', 'desktop_ice_signaling_failed', 'desktop_ice_ack_timeout', 'desktop_ice_candidate_failed', 'desktop_connection_timeout', 'desktop_connection_failed', 'desktop_channel_timeout', 'desktop_disconnected', 'desktop_channel_failed', 'desktop_media_failed', 'desktop_recovery_timeout'].includes(code)) return copy.networkFailed
  if (['desktop_not_ready', 'desktop_target_failed', 'desktop_source_closed', 'desktop_prepare_timeout'].includes(code)) return copy.targetFailed
  if (['desktop_viewer_failed', 'desktop_video_playback_failed'].includes(code)) return copy.viewerFailed
  if (code.includes('stale')) return copy.stale
  return copy.failed
}
