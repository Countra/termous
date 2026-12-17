import type { ImageTarget, Region, Snapshot, Step, Target } from '#entities/desktop-workflow'

export type ImageSlot = 'target' | 'end_target' | 'image'
export function stepImage(step: Step, slot: ImageSlot) { return slot === 'image' ? step.image : step[slot]?.image }
export function setStepImage(step: Step, slot: ImageSlot, image: ImageTarget): Step {
  return slot === 'image' ? { ...step, image } : setStepTarget(step, slot, { kind: 'image', image })
}
export function setStepTarget(step: Step, slot: 'target' | 'end_target', target: Target): Step {
  const bindings = { ...step.bindings }
  if (slot === 'target' && target.kind !== 'point') { delete bindings.x; delete bindings.y }
  if (target.kind !== 'ocr') delete bindings[slot === 'target' ? 'target_ocr_text' : 'end_target_ocr_text']
  return { ...step, [slot]: target, bindings }
}
export const blankImage = (): ImageTarget => ({ asset_id: '', threshold: .95, scales: [1], offset: { x: 0, y: 0 } })

export function previewRegion(source: Pick<Partial<ImageTarget>, 'region' | 'window_projection' | 'reference_width' | 'reference_height'> | undefined, meta: Snapshot['metadata'] | undefined): Region | undefined {
  if (!source?.region || !meta) return
  const region = source.region
  const from = source.window_projection
  const to = meta.window_projection
  if (!from) {
    if (meta.window_scene || source.reference_width !== meta.desktop_width || source.reference_height !== meta.desktop_height) return
    if (region.x >= 0 && region.y >= 0 && region.width > 0 && region.height > 0 &&
      region.x + region.width <= meta.width && region.y + region.height <= meta.height) return region
    return
  }
  if (!to || from.scale <= 0 || to.scale <= 0) return
  const mapX = (x: number) => (x - from.x) / from.scale * to.scale + to.x
  const mapY = (y: number) => (y - from.y) / from.scale * to.scale + to.y
  const left = Math.max(0, Math.floor(mapX(region.x)))
  const top = Math.max(0, Math.floor(mapY(region.y)))
  const right = Math.min(meta.width, Math.ceil(mapX(region.x + region.width)))
  const bottom = Math.min(meta.height, Math.ceil(mapY(region.y + region.height)))
  if (right > left && bottom > top) return { x: left, y: top, width: right - left, height: bottom - top }
}
