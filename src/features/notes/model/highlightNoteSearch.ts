import type { NoteSearchLocation } from '#common/contracts'

const highlightName = 'termous-note-search'

export function revealNoteSearch(root: HTMLElement, location: NoteSearchLocation) {
  const elements = [...root.querySelectorAll<HTMLElement>('[data-note-search-start][data-note-search-end]')]
    .filter(element => {
      const start = Number(element.dataset.noteSearchStart)
      const end = Number(element.dataset.noteSearchEnd)
      return start <= location.block.start && end > location.block.start
    })
  const block = elements.sort((first, second) => size(first) - size(second))[0]
  const container = root.closest<HTMLElement>('[data-note-document-scroll]')
  if (!container || !block) return

  const content = block.querySelector<HTMLElement>('[data-note-search-content]') ?? block
  const range = matchRange(content, location)
  const target = range?.getClientRects()[0] ?? block.getBoundingClientRect()
  const horizontal = range && content.closest<HTMLElement>('pre, table')
  if (horizontal && horizontal.scrollWidth > horizontal.clientWidth) {
    const bounds = horizontal.getBoundingClientRect()
    if (target.left < bounds.left || target.right > bounds.right) {
      horizontal.scrollLeft += target.left - bounds.left - 12
    }
  }
  const top = target.top - container.getBoundingClientRect().top + container.scrollTop
  container.scrollTop = Math.max(0, top - 48)

  if (range && typeof Highlight === 'function' && typeof CSS !== 'undefined' && CSS.highlights) {
    const highlight = new Highlight(range)
    CSS.highlights.set(highlightName, highlight)
    return () => {
      if (CSS.highlights.get(highlightName) === highlight) CSS.highlights.delete(highlightName)
    }
  }
  block.dataset.noteSearchActive = 'true'
  return () => { delete block.dataset.noteSearchActive }
}

function size(element: HTMLElement) {
  return Number(element.dataset.noteSearchEnd) - Number(element.dataset.noteSearchStart)
}

function matchRange(root: HTMLElement, location: NoteSearchLocation) {
  const parts = [...root.querySelectorAll<HTMLElement>('[data-note-search-part]')]
  const runs: {node: Node; start: number; end: number}[] = []
  let text = ''
  for (const part of parts.length ? parts : [root]) {
    if (text) text += '\n'
    const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest('button, [hidden], [aria-hidden="true"]')
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
      },
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.textContent ?? ''
      const start = text.length
      text += value
      runs.push({node, start, end: text.length})
    }
  }
  // 优先使用已核对的可见偏移。渲染空白存在差异时，只定位唯一的文本命中。
  let {start, end} = location.visible
  if (text.slice(start, end) !== location.text) {
    start = text.indexOf(location.text)
    if (start < 0 || text.indexOf(location.text, start + 1) !== -1) return
    end = start + location.text.length
  }
  const first = runs.find(run => run.start <= start && start < run.end)
  const last = runs.find(run => run.start < end && end <= run.end)
  if (!first || !last) return
  const range = document.createRange()
  range.setStart(first.node, start - first.start)
  range.setEnd(last.node, end - last.start)
  return range
}
