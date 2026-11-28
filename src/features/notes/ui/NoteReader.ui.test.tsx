import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { NoteSearchLocation } from '#common/contracts'
import type { Note } from '#entities/note'
import { ShortcutTestApp as App } from '../../../test/ShortcutTestApp'
import { NoteReader } from './NoteReader'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

it('将 Markdown 代码块中超出可视区的命中横向滚入视野', () => {
  const prefix = 'a'.repeat(300)
  const code = prefix + '端口'
  const body = '```bash\n' + code + '\n```'
  const note: Note = { id: 'n1', title: '命令', body, revision: 1, group_id: '', tags: [], references: [], updated_at: '' }
  const location: NoteSearchLocation = {
    revision: 1, body_digest: '', block_digest: '', occurrence: 0,
    block: { start: 8, end: 8 + code.length }, visible: { start: prefix.length, end: code.length }, text: '端口',
  }
  const renderReader = (search?: NoteSearchLocation) =>
    <App><div data-note-document-scroll><NoteReader note={note} variant="library" search={search} /></div></App>
  const view = render(renderReader())
  const pre = screen.getByText(code).closest('pre')!
  Object.defineProperties(pre, { clientWidth: { value: 160 }, scrollWidth: { value: 620 } })
  const bounds = vi.spyOn(pre, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 50, 160, 32))
  const rects = vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([new DOMRect(360, 55, 24, 16)] as unknown as DOMRectList)
  try {
    view.rerender(renderReader(location))
    expect(pre.scrollLeft).toBe(338)
  } finally {
    rects.mockRestore()
    bounds.mockRestore()
  }
})
