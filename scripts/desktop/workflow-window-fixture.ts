import type { Definition, OCRSpan, Run, Script, Version, WorkflowGateway } from '#entities/desktop-workflow'
import type { RemoteDesktopSession } from '#entities/remote-desktop'
import { analysisFixture } from './analysis-fixture'
import { createReviewHistory, reviewDefinition } from './workflow-review-fixture'
import { decodeOCRPreview } from '../../src/features/desktop-workflows/api/ocrResponse'

export function createWorkflowWindowFixture({ history = false } = {}) {
  const now = new Date().toISOString()
  let script: Script = { id: 'inspection', name: '发布前环境检查', description: '检查服务状态并保存截图。', tags: ['巡检'], revision: 1, created_at: now, updated_at: now }
  let definition: Definition = { schema_version: 2, parameters: [], steps: [
    { id: 'open', kind: 'pointer.click', name: '打开监控面板', action: {}, target: { kind: 'point', x: 120, y: 100 } },
    { id: 'wait', kind: 'delay', name: '等待页面加载', action: {}, delay_ms: 1000 },
    { id: 'capture', kind: 'capture', name: '保存检查结果', action: {} },
    { id: 'ocr', kind: 'ocr.read', name: '读取状态文字', action: {}, ocr: { text: 'Healthy', text_confidence: .5, ocr_max_side: 1600 } },
  ] }
  if (history) definition = structuredClone(reviewDefinition)
  const versions: Version[] = [{ script_id: script.id, number: script.revision, definition: structuredClone(definition), created_at: now }]
  const review = history ? createReviewHistory(now) : undefined
  const runs: Run[] = review?.runs ?? []
  const starts = new Map<string, Run>()
  const controls = new Map<string, Run>()
  const trials = new Map<string, string>()
  const assets = new Map<string, Blob>()
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720
  const context = canvas.getContext('2d')!
  context.fillStyle = '#17202d'; context.fillRect(0, 0, 1280, 720)
  context.fillStyle = '#101824'; context.fillRect(0, 0, 200, 720)
  context.font = '24px sans-serif'; context.fillStyle = '#e4edf6'; context.fillText('Operations overview', 240, 68)
  context.font = '15px sans-serif'; context.fillStyle = '#8d9eb2'; context.fillText('Workspace', 28, 68)
  for (let i = 0; i < 4; i++) {
    context.fillStyle = '#233146'; context.fillRect(240, 108 + i * 132, 990, 108)
    context.fillStyle = '#d9e3ee'; context.fillText(`Service ${i + 1}`, 264, 146 + i * 132)
    context.fillStyle = '#73c6ac'; context.fillText('Healthy', 1100, 146 + i * 132)
  }
  const screenshot = new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('截图生成失败')), 'image/png'))
  const metadata = { connection_generation: 1, display_epoch: 1, frame_sequence: 1, desktop_width: 1280, desktop_height: 720,
    region: { x: 0, y: 0, width: 1280, height: 720 }, width: 1280, height: 720, captured_at: now }
  const missing = async (): Promise<never> => { throw new Error('此合成数据夹具不支持该操作') }
  const gateway: WorkflowGateway = {
    analysisFull: missing, renderAnalysisImage: missing, ocrDefaults: async () => ({ text_confidence: .5, ocr_max_side: 1600 }), ocrReport: missing,
    previewOCR: async (_id, query, signal) => {
      signal?.throwIfAborted()
      // 受控样例包含四行相同文字，用于验证范围筛选后不重新编号。
      const spans: OCRSpan[] = Array.from({ length: 4 }, (_, id) => {
        const y = 136 + id * 132
        const region = query.region
        const matched = (!region || (1129 >= region.x && 1129 < region.x + region.width && y >= region.y && y < region.y + region.height)) && (!query.text || query.text === 'Healthy')
        return { id, text: 'Healthy', confidence: .96, bbox_xyxy: [1100, 126 + id * 132, 1160, 148 + id * 132], center_xy: [1129, y], matched }
      })
      const result = { capture: { metadata }, observation: {
        role: '', width: 1280, height: 720, parameters: { text_confidence: query.text_confidence, ocr_max_side: query.ocr_max_side },
        recognized_count: spans.length, matched_count: spans.filter(span => span.matched).length, selected_ids: [], truncated: false, truncation_reasons: [],
        device: 'cpu', fingerprint: 'a'.repeat(64), duration_ms: 12,
        spans,
      } }
      // 真实 Chromium 解析 multipart，覆盖 Blob 丢失分隔符及独立窗口二进制转发。
      const form = new FormData()
      form.append('result', new Blob([JSON.stringify(result)], { type: 'application/json' }), 'result')
      form.append('image', await screenshot, 'image')
      const response = new Response(form)
      return decodeOCRPreview(await response.blob(), response.headers.get('Content-Type') ?? '')
    },
    validateAnalysisAction: missing, submitAnalysis: missing, getAnalysis: missing, listAnalyses: missing, cancelAnalysis: missing, clearAnalyses: missing, analysisElements: missing, analysisElement: missing, analysisSpans: missing, analysisSpan: missing, analysisGeometry: missing, analysisDiagnostics: missing, exportAnalysis: missing, analysisStorage: missing, analysisImage: missing, deleteAnalysis: missing,
    list: async () => [structuredClone(script)], listRuns: async () => structuredClone(runs),
    get: async () => ({ script: structuredClone(script), version: { script_id: script.id, number: script.revision, definition: structuredClone(definition), created_at: now } }),
    save: async (_id, value) => { definition = structuredClone(value.definition); script = { ...script, ...value, revision: script.revision + 1 }; versions.unshift({ script_id: script.id, number: script.revision, definition: structuredClone(definition), created_at: now }); return structuredClone(script) },
    remove: missing, restore: missing, deleteVersions: missing,
    versionHistory: async () => {
      const summarize = ({ number, created_at, name }: Version) => ({ number, created_at, name: name || script.name, author: { origin: 'app' as const }, protected: false })
      return { current: summarize(versions[0]), items: versions.slice(1).map(summarize), history_count: versions.length - 1, history_limit: 50, protected_count: 0 }
    },
    version: async (_id, number) => {
      const version = versions.find(item => item.number === number)
      if (!version) throw new Error('版本不存在')
      return structuredClone(version)
    },
    // 夹具只模拟空流程诊断，正式结构校验始终由 Core 提供。
    validate: async value => value.steps.some(step => !step.disabled) ? [] : [{ field: 'steps', code: 'steps_required' }],
    openPreview: async () => ({ id: crypto.randomUUID(), state: 'ready' }),
    closePreview: async id => { trials.delete(id) },
    executePreviewStep: async (id, input, signal) => {
      signal?.throwIfAborted()
      if ('release' in input) {
        if (trials.get(id) !== input.release) throw new Error('归还的控制权与原预览或步骤不匹配')
        trials.delete(id)
        return { state: 'released' }
      }
      if (input.step.kind !== 'pointer.click' || input.step.target?.x !== 120) throw new Error('未收到当前选中的点击步骤')
      trials.set(id, input.client_request_id)
      return { state: 'accepted', hold_ms: 180_000 }
    },
    capture: async () => ({ blob: await screenshot, metadata }), match: async () => ({ capture: { metadata }, result: { state: 'not_found', candidates: [] }, image: await screenshot }),
    upload: async file => { const id = crypto.randomUUID(); assets.set(id, file); return { id, width: 10, height: 10, size: file.size, sha256: '', created_at: now } },
    asset: async id => { if (history && id === 'review-image') return screenshot; const blob = assets.get(id); if (!blob) throw new Error('资源不存在'); return blob },
    start: async input => {
      if (starts.has(input.request_id)) return structuredClone(starts.get(input.request_id)!)
      const run: Run = { id: crypto.randomUUID(), script_id: script.id, version: input.version, name: script.name, state: 'paused', phase: 'paused', executed: 0, assertions: 0,
        revision: 1, session_id: 'desktop', target_name: '运维工作站', protocol: 'vnc', started_at: now }
      runs.unshift(run); starts.set(input.request_id, run); return structuredClone(run)
    },
    run: async id => {
      const run = runs.find(item => item.id === id)
      if (!run) throw new Error('执行记录不存在')
      const version = versions.find(item => item.number === run.version)
      const steps = review?.steps.get(id) ?? version?.definition.steps.slice(0, run.executed).map((step, index) => ({
        run_id: id, index: index + 1, step_id: step.id, occurrence: String(index + 1), kind: step.kind, state: 'completed', started_at: now, finished_at: now,
      })) ?? []
      return { run: structuredClone(run), steps: structuredClone(steps) }
    },
    runDefinition: async id => {
      const run = runs.find(item => item.id === id)
      const version = versions.find(item => item.number === run?.version)
      if (!version) throw new Error('执行定义不存在')
      return structuredClone(version.definition)
    },
    control: async (id, request, action) => {
      if (controls.has(request)) return structuredClone(controls.get(request)!)
      const run = runs.find(item => item.id === id); if (!run) throw new Error('执行记录不存在')
      if (action === 'step') run.executed++
      else run.state = action === 'cancel' ? 'cancelled' : action === 'resume' ? 'running' : 'paused'
      run.phase = run.state; run.revision++; controls.set(request, structuredClone(run)); return structuredClone(run)
    },
    eventsURL: () => 'ws://fixture.invalid/events',
  }
  const session = { id: 'desktop', profile_name: '运维工作站', protocol: 'vnc', connection_generation: 1, status: 'streaming' } as RemoteDesktopSession
  return { gateway: { ...gateway, ...analysisFixture }, sessions: [session] }
}
