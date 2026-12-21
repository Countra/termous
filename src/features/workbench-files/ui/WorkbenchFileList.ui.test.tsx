import { useCallback, useRef, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ShortcutRuntimeProvider } from '#app/shortcut-runtime'
import type { FileSession, RemoteFileEntry } from '#entities/file'
import { useWorkbenchFileMove } from '../model/useWorkbenchFileMove'
import type { ShortcutSettings } from '#entities/shortcuts'
import { clipboardCapabilitiesFixture } from '../../../test/systemClipboard'
import { WorkbenchFileList } from './WorkbenchFileList'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const shortcutSettings: ShortcutSettings = {
  schema_version: 1,
  overrides: {},
}

const entries: RemoteFileEntry[] = [
  {
    name: 'first.txt',
    path: '/workspace/first.txt',
    kind: 'file',
    size: 12,
    modified_at: '2026-08-22T00:00:00Z',
    is_hidden: false,
  },
  {
    name: 'target.txt',
    path: '/workspace/target.txt',
    kind: 'file',
    size: 24,
    modified_at: '2026-08-22T00:00:00Z',
    is_hidden: false,
  },
]

interface FileListHarnessProps {
  onMove?: (session: FileSession, paths: string[], target: string) => void
  generation?: number
  onUpload?: (target: string) => void
  listEntries?: RemoteFileEntry[]
  listingPath?: string
  interactionDisabled?: boolean
  navigationPending?: boolean
  initialPlaceholder?: boolean
  onPaste?: () => void
  onCopySelection?: (mode: 'copy' | 'cut', paths: string[]) => boolean
  onDeleteSelection?: (paths: string[]) => boolean
  onCopyToSystem?: (paths: string[]) => void
  revealPath: string | null
  initialSelectedPaths?: string[]
  onSelectPaths?: (paths: string[]) => void
  onRevealSettled?: (path: string) => void
}

function FileListHarness({
  onMove,
  generation = 1,
  onUpload,
  listEntries = entries,
  listingPath = '/workspace',
  interactionDisabled = false,
  navigationPending = false,
  initialPlaceholder = false,
  onPaste,
  onCopySelection,
  onDeleteSelection,
  onCopyToSystem,
  revealPath,
  initialSelectedPaths = [],
  onSelectPaths,
  onRevealSettled,
}: FileListHarnessProps) {
  const [selectedPaths, setSelectedPaths] = useState(initialSelectedPaths)
  const listRef = useRef<HTMLDivElement>(null)
  const fileMove = useWorkbenchFileMove({
    id: 'files', host_id: 'host', origin: 'app', current_path: '/workspace', started_at: '',
    status: 'connected', connection_generation: generation,
  }, '/workspace', listEntries, !onMove, onMove ?? (() => undefined))
  const handleSelectPaths = useCallback((paths: string[]) => {
    setSelectedPaths(paths)
    onSelectPaths?.(paths)
  }, [onSelectPaths])

  return (
    <ShortcutRuntimeProvider settings={shortcutSettings}>
      {onMove && <button {...fileMove.targetProps('/')}>根目录</button>}
      <WorkbenchFileList
        fileMove={fileMove}
        onPaste={onPaste}
        onCopySelection={onCopySelection}
        onDeleteSelection={onDeleteSelection}
        onCopyToSystem={onCopyToSystem}
        entries={listEntries}
        interactionDisabled={interactionDisabled}
        selectedPaths={selectedPaths}
        listingPath={listingPath}
        loading={false}
        initialPlaceholder={initialPlaceholder}
        initialPending={false}
        navigationPending={navigationPending}
        pendingPath=""
        uploading={false}
        revealPath={revealPath}
        listRef={listRef}
        menuFor={() => ({ items: [] })}
        onSelectPaths={handleSelectPaths}
        onOpen={async () => true}
        onScroll={() => undefined}
        onUploadDrop={target => onUpload?.(target)}
        onUploadFiles={() => undefined}
        onRevealSettled={onRevealSettled}
      />
    </ShortcutRuntimeProvider>
  )
}

let nextFrameId = 0
let frameCallbacks = new Map<number, FrameRequestCallback>()

function flushAnimationFrames() {
  const callbacks = [...frameCallbacks.values()]
  frameCallbacks.clear()
  act(() => {
    callbacks.forEach((callback) => callback(0))
  })
}

function rect(top: number, bottom: number): DOMRect {
  return {
    x: 0,
    y: top,
    width: 200,
    height: bottom - top,
    top,
    right: 200,
    bottom,
    left: 0,
    toJSON: () => ({}),
  }
}

describe('工作台文件列表定位', () => {
  beforeEach(() => {
    nextFrameId = 0
    frameCallbacks = new Map()
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      const frameId = ++nextFrameId
      frameCallbacks.set(frameId, callback)
      return frameId
    }))
    vi.stubGlobal('cancelAnimationFrame', vi.fn((frameId: number) => {
      frameCallbacks.delete(frameId)
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('多选移动到目录、目录拖到根路径，拒绝自身和重连前的拖拽，保留外部上传', () => {
    const folder: RemoteFileEntry = { ...entries[0], path: '/workspace/docs', name: 'docs', kind: 'directory' }
    const move = vi.fn()
    const upload = vi.fn()
    const paths = entries.map(entry => entry.path)
    const tree = (generation: number) => <FileListHarness revealPath={null} generation={generation}
      listEntries={[...entries, folder]} initialSelectedPaths={paths} onMove={move} onUpload={upload} />
    const view = render(tree(1))
    const data = new Map<string, string>()
    const drag = { dataTransfer: {
      get types() { return [...data.keys()] },
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type),
      dropEffect: '',
    } }
    const docs = screen.getByRole('option', { name: 'docs' })
    const root = screen.getByText('根目录')
    fireEvent.dragStart(screen.getByRole('option', { name: 'first.txt' }), drag)
    fireEvent.dragOver(docs, drag)
    expect(docs).toHaveAttribute('data-move-target', 'true')
    expect(drag.dataTransfer.dropEffect).toBe('move')
    fireEvent.drop(docs, drag)
    expect(move).toHaveBeenCalledWith(expect.objectContaining({ id: 'files' }), paths, folder.path)
    fireEvent.dragStart(docs, drag)
    fireEvent.dragOver(docs, drag)
    expect(docs).not.toHaveAttribute('data-move-target')
    fireEvent.drop(docs, drag)
    expect(move).toHaveBeenCalledTimes(1)
    fireEvent.dragOver(root, drag)
    expect(root).toHaveAttribute('data-move-target', 'true')
    fireEvent.drop(root, { dataTransfer: { ...drag.dataTransfer, getData: () => 'other-panel' } })
    expect(move).toHaveBeenCalledTimes(1)
    fireEvent.drop(root, drag)
    expect(root).not.toHaveAttribute('data-move-target')
    expect(move).toHaveBeenLastCalledWith(expect.anything(), [folder.path], '/')
    fireEvent.dragStart(docs, drag)
    view.rerender(tree(2))
    fireEvent.drop(root, drag)
    expect(move).toHaveBeenCalledTimes(2)
    fireEvent.dragStart(screen.getByRole('option', { name: 'first.txt' }), drag)
    view.rerender(<FileListHarness revealPath={null} generation={2}
      listEntries={[folder]} onMove={move} onUpload={upload} />)
    fireEvent.drop(root, drag)
    expect(move).toHaveBeenCalledTimes(2)
    fireEvent.drop(docs, { dataTransfer: { types: ['Files'] } })
    expect(upload).toHaveBeenCalledWith(folder.path)
  })

  it('目标存在时选中并滚动聚焦，清空后可再次定位同一路径', () => {
    const onSelectPaths = vi.fn()
    const onRevealSettled = vi.fn()
    const view = render(
      <FileListHarness
        revealPath="/workspace/target.txt"
        onSelectPaths={onSelectPaths}
        onRevealSettled={onRevealSettled}
      />,
    )
    const list = screen.getByRole('listbox')
    const target = screen.getByRole('option', { name: 'target.txt' })
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 100))
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(rect(110, 140))

    expect(onSelectPaths).toHaveBeenCalledWith(['/workspace/target.txt'])
    expect(onRevealSettled).toHaveBeenCalledWith('/workspace/target.txt')
    expect(target).toHaveAttribute('aria-selected', 'true')

    flushAnimationFrames()

    expect(target).toHaveFocus()
    expect(list.scrollTop).toBe(40)

    view.rerender(
      <FileListHarness
        revealPath={null}
        onSelectPaths={onSelectPaths}
        onRevealSettled={onRevealSettled}
      />,
    )
    view.rerender(
      <FileListHarness
        revealPath="/workspace/target.txt"
        onSelectPaths={onSelectPaths}
        onRevealSettled={onRevealSettled}
      />,
    )
    flushAnimationFrames()

    expect(onSelectPaths).toHaveBeenCalledTimes(2)
    expect(onRevealSettled).toHaveBeenCalledTimes(2)
  })

  it('目录加载和键盘导航期间切回终端，迟到的聚焦不会抢占终端', () => {
    const folder: RemoteFileEntry = { ...entries[0], kind: 'directory', name: 'dir', path: '/workspace/dir' }
    const view = render(<><textarea /><FileListHarness revealPath={null} listEntries={[folder, ...entries]} /></>)
    const terminal = screen.getByRole('textbox')
    const row = screen.getByRole('option', { name: 'dir' })
    act(() => row.focus())
    fireEvent.keyDown(row, { key: 'ArrowDown', code: 'ArrowDown' })
    act(() => terminal.focus())
    flushAnimationFrames()
    expect(terminal).toHaveFocus()
    act(() => row.focus())
    fireEvent.click(row)
    act(() => terminal.focus())
    view.rerender(<><textarea /><FileListHarness revealPath={null} listingPath={folder.path} listEntries={[]} /></>)
    expect(terminal).toHaveFocus()
  })

  it('Delete 只确认显式选区，不响应单纯聚焦、长按、组合输入或终端按键', () => {
    const remove = vi.fn(() => true)
    render(<><textarea /><FileListHarness revealPath={null} onDeleteSelection={remove} /></>)
    const row = screen.getByRole('option', { name: 'target.txt' })
    const key = { key: 'Delete', code: 'Delete' }
    act(() => row.focus())
    fireEvent.keyDown(row, key)
    fireEvent.keyDown(row, { key: 'a', code: 'KeyA', ctrlKey: true })
    fireEvent.keyDown(row, { ...key, isComposing: true })
    fireEvent.keyDown(row, { ...key, repeat: true })
    fireEvent.keyDown(row, { ...key, shiftKey: true })
    expect(remove).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(row, key)).toBe(false)
    fireEvent.keyDown(row, { ...key, repeat: true })
    fireEvent.keyUp(row, key)
    const terminal = screen.getByRole('textbox')
    act(() => terminal.focus())
    expect(fireEvent.keyDown(terminal, key)).toBe(true)
    expect(fireEvent.keyDown(row, key)).toBe(true)
    expect(remove).toHaveBeenCalledExactlyOnceWith(entries.map(entry => entry.path))
  })

  it('选区包含失效路径时不部分删除', () => {
    const remove = vi.fn(() => true)
    render(<FileListHarness revealPath={null} initialSelectedPaths={[entries[0].path, '/gone']} onDeleteSelection={remove} />)
    const list = screen.getByRole('listbox')
    act(() => list.focus())
    fireEvent.keyDown(list, { key: 'Delete', code: 'Delete' })
    expect(remove).not.toHaveBeenCalled()
  })

  it('系统剪贴板不可用时仍可全选、复制、剪切，焦点离开文件区后不拦截终端按键', () => {
    const copy = vi.fn(() => true)
    render(<><textarea aria-label="终端" /><FileListHarness revealPath={null} onCopySelection={copy} /></>)
    const row = screen.getByRole('option', { name: 'target.txt' })
    act(() => row.focus())
    const c = { key: 'c', code: 'KeyC', ctrlKey: true }
    fireEvent.keyDown(row, { ...c, isComposing: true })
    fireEvent.keyDown(row, { ...c, repeat: true })
    expect(copy).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(row, c)).toBe(false)
    expect(copy).toHaveBeenCalledWith('copy', ['/workspace/target.txt'])
    fireEvent.keyDown(row, { key: 'a', code: 'KeyA', ctrlKey: true })
    fireEvent.keyDown(row, { key: 'x', code: 'KeyX', ctrlKey: true })
    expect(copy).toHaveBeenLastCalledWith('cut', entries.map(entry => entry.path))
    const terminal = screen.getByRole('textbox')
    act(() => terminal.focus())
    expect(fireEvent.keyDown(terminal, c)).toBe(true)
    expect(fireEvent.keyDown(row, c)).toBe(true)
    expect(copy).toHaveBeenCalledTimes(2)
  })

  it('Ctrl+Shift+C 优先复制多选到系统，未选择时复制焦点项，并忽略输入法组合按键', (context) => {
    const capabilities = clipboardCapabilitiesFixture('unsupported', 'ready')
    context.onTestFinished(() => capabilities.disconnect())
    const copy = vi.fn()
    const view = render(<FileListHarness revealPath={null} initialSelectedPaths={entries.map(entry => entry.path)} onCopyToSystem={copy} />)
    const row = screen.getByRole('option', { name: 'target.txt' })
    act(() => row.focus())
    fireEvent.keyDown(row, { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true, isComposing: true })
    fireEvent.keyDown(row, { key: 'c', code: 'KeyC', ctrlKey: true })
    expect(copy).not.toHaveBeenCalled()
    fireEvent.keyDown(row, { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true })
    expect(copy).toHaveBeenCalledWith(entries.map(entry => entry.path))
    view.unmount()
    copy.mockClear()
    render(<FileListHarness revealPath={null} onCopyToSystem={copy} />)
    const focused = screen.getByRole('option', { name: 'target.txt' })
    act(() => focused.focus())
    fireEvent.keyDown(focused, { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true })
    expect(copy).toHaveBeenCalledWith(['/workspace/target.txt'])
  })

  it('Ctrl+V 只在文件列表聚焦时粘贴，输入框及输入法组合输入不触发上传', () => {
    const paste = vi.fn()
    render(<><input aria-label="路径" /><FileListHarness revealPath={null} onPaste={paste} /></>)
    const row = screen.getByRole('option', { name: 'target.txt' })
    act(() => row.focus())
    fireEvent.keyDown(row, { key: 'v', code: 'KeyV', ctrlKey: true, isComposing: true })
    expect(paste).not.toHaveBeenCalled()
    fireEvent.keyDown(row, { key: 'v', code: 'KeyV', ctrlKey: true })
    expect(paste).toHaveBeenCalledOnce()
    const input = screen.getByRole('textbox')
    act(() => input.focus())
    fireEvent.keyDown(input, { key: 'v', code: 'KeyV', ctrlKey: true })
    expect(paste).toHaveBeenCalledOnce()
  })

  it.each([{ listEntries: [] }, { listEntries: entries }])('列表容器聚焦时支持系统粘贴，不依赖目录内存在文件：%j', ({ listEntries }) => {
    const paste = vi.fn()
    render(<FileListHarness revealPath={null} listEntries={listEntries} onPaste={paste} />)
    const list = screen.getByRole('listbox')
    act(() => list.focus())
    fireEvent.keyDown(list, { key: 'v', code: 'KeyV', ctrlKey: true, isComposing: true })
    expect(paste).not.toHaveBeenCalled()
    fireEvent.keyDown(list, { key: 'v', code: 'KeyV', ctrlKey: true })
    fireEvent.keyDown(list, { key: 'v', code: 'KeyV', ctrlKey: true, repeat: true })
    expect(paste).toHaveBeenCalledOnce()
  })

  it.each([
    { interactionDisabled: true },
    { navigationPending: true },
    { initialPlaceholder: true },
  ])('不可操作的空目录不触发粘贴上传：%j', (lockedState) => {
    const paste = vi.fn()
    const view = render(<FileListHarness revealPath={null} listEntries={[]} {...lockedState} onPaste={paste} />)
    const list = screen.getByRole('listbox')
    act(() => list.focus())
    fireEvent.keyDown(list, { key: 'v', code: 'KeyV', ctrlKey: true })
    expect(paste).not.toHaveBeenCalled()
    view.rerender(<FileListHarness revealPath={null} listEntries={[]} onPaste={paste} />)
    fireEvent.keyDown(list, { key: 'v', code: 'KeyV', ctrlKey: true })
    expect(paste).toHaveBeenCalledOnce()
  })

  it('空目录中的上传按钮聚焦时不被列表快捷键接管', () => {
    const paste = vi.fn()
    render(<FileListHarness revealPath={null} listEntries={[]} onPaste={paste} />)
    const upload = screen.getByRole('button', { name: 'files.uploadFiles' })
    act(() => upload.focus())
    fireEvent.keyDown(upload, { key: 'v', code: 'KeyV', ctrlKey: true })
    expect(paste).not.toHaveBeenCalled()
  })

  it('目标不在当前目录时保留已有选择且不聚焦或回报完成', () => {
    const onSelectPaths = vi.fn()
    const onRevealSettled = vi.fn()
    render(
      <FileListHarness
        revealPath="/workspace/missing.txt"
        initialSelectedPaths={['/workspace/first.txt']}
        onSelectPaths={onSelectPaths}
        onRevealSettled={onRevealSettled}
      />,
    )

    expect(screen.getByRole('option', { name: 'first.txt' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('option', { name: 'target.txt' })).toHaveAttribute(
      'aria-selected',
      'false',
    )
    expect(onSelectPaths).not.toHaveBeenCalled()
    expect(onRevealSettled).not.toHaveBeenCalled()
    expect(frameCallbacks.size).toBe(0)
  })
})
