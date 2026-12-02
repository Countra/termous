type Dimensions = { width: number; height: number }

// object-fit 使用实际解码宽高；编码尺寸取偶数后，逻辑画布与视频宽高比可略有差异。
export function desktopVideoRect(view: Dimensions, source: Dimensions, videoWidth: number, videoHeight: number) {
  const width = videoWidth || source.width, height = videoHeight || source.height
  if (!width || !height || !source.width || !source.height || !view.width || !view.height) return
  const fit = Math.min(view.width / width, view.height / height)
  return {
    left: (view.width - width * fit) / 2, top: (view.height - height * fit) / 2,
    scaleX: width * fit / source.width, scaleY: height * fit / source.height,
  }
}
