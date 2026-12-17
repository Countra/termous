type Dimensions = { width: number; height: number }

// 合成窗口由画布决定内容框，其余视频按解码宽高比计算留边。
export function desktopVideoRect(view: Dimensions, source: Dimensions, videoWidth: number, videoHeight: number, fillsBox = false) {
  const width = videoWidth || source.width, height = videoHeight || source.height
  if (!width || !height || !source.width || !source.height || !view.width || !view.height) return
  if (fillsBox) return { left: 0, top: 0, scaleX: view.width / source.width, scaleY: view.height / source.height }
  const fit = Math.min(view.width / width, view.height / height)
  return {
    left: (view.width - width * fit) / 2, top: (view.height - height * fit) / 2,
    scaleX: width * fit / source.width, scaleY: height * fit / source.height,
  }
}
