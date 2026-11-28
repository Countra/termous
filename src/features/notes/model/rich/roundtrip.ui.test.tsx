import {expect, it} from 'vitest'
import {EditorState} from 'prosemirror-state'
import {DOMParser, DOMSerializer} from 'prosemirror-model'
import {forwardBlock, parseNoteMarkdown, serializeForwardBlock} from '#entities/note'
import {projectRich} from './project'
import {writeRich} from './write'

const payload = '{"version":1,"mode":"local","name":"容器后台","ssh_profile_id":"ssh_fixture","bind_port":8080,"target_host":"127.0.0.1","target_port":80}'
const block = '```termous-forward\n' + payload + '\n```'

it('正文切换保持原文，修改普通段落保留表格、脚注、转发和 shell 原始片段', () => {
  const tail = [
    '| 项目 | 路径 |\n| :--- | ---: |\n| 应用 | /admin |',
    '查看[^ref]\n\n[^ref]: 原始脚注',
    block,
    '~~~sh\nprintf "  keep  "\n~~~',
  ].join('\r\n\r\n')
  const source = '容器运维\r\n\r\n' + tail
  const projection = projectRich(source)
  expect(writeRich(projection.document, projection)).toBe(source)
  expect(projection.document.child(1).type.name).toBe('table')
  expect(projection.document.child(4).type.name).toBe('forward_block')
  const state = EditorState.create({doc: projection.document})
  const changed = writeRich(state.tr.insertText('本地 ', 1).doc, projection)
  expect(changed).toBe('本地 容器运维\n\n' + tail)
})

it('段落之间新增的空行可保存、重新编辑和删除', () => {
  const source = '第一段\n\n第二段'
  const projection = projectRich(source)
  const state = EditorState.create({doc: projection.document})
  const paragraph = state.schema.nodes.paragraph.create()
  const afterFirst = state.doc.firstChild!.nodeSize
  const edited = state.tr.insert(afterFirst, [paragraph, paragraph]).doc
  const saved = writeRich(edited, projection)
  expect(saved).toBe('第一段\n\n&nbsp;\n\n&nbsp;\n\n第二段')

  const reopened = projectRich(saved)
  expect(reopened.document.childCount).toBe(4)
  expect(reopened.document.child(1).content.size).toBe(0)
  expect(reopened.document.child(2).content.size).toBe(0)
  const next = EditorState.create({doc: reopened.document})
  const removed = next.tr.delete(afterFirst, afterFirst + 2 * paragraph.nodeSize).doc
  expect(writeRich(removed, reopened)).toBe(source)
})

it('保留未闭合围栏，避免富文本在其后新增的正文被吞进代码块', () => {
  const source = '标题\n\n```shell\nunfinished'
  const projection = projectRich(source)
  expect(writeRich(projection.document, projection)).toBe(source)
  const state = EditorState.create({doc: projection.document})
  const schema = state.schema
  const transaction = state.tr.insert(state.doc.content.size, schema.nodes.paragraph.create(null, schema.text('后续正文')))
  expect(() => writeRich(transaction.doc, projection)).toThrow(RangeError)
})

it('编辑同段文字时保留行内代码的链接与强调', () => {
  const projection = projectRich('运行 [**`docker ps`**](https://example.test) 后查看')
  const state = EditorState.create({doc: projection.document})
  const updated = writeRich(state.tr.insertText('先', 1).doc, projection)
  const code = projectRich(updated).document.firstChild?.child(1)
  expect(code?.text).toBe('docker ps')
  expect(code?.marks.map(mark => mark.type.name)).toEqual(['strong', 'code', 'link'])
  expect(code?.marks.find(mark => mark.type.name === 'link')?.attrs.href).toBe('https://example.test')
})

it('围栏字符或长度不匹配时按未闭合的 Markdown 保留', () => {
  for (const source of ['````shell\npwd\n```', '```shell\npwd\n~~~']) {
    const projection = projectRich(source)
    expect(projection.document.firstChild?.type.name).toBe('raw_markdown')
    expect(writeRich(projection.document, projection)).toBe(source)
  }
})

it('富文本剪贴板保留笔记转发、原文块、代码语言和任务状态', () => {
  const projection = projectRich(['![截图](/image.png)', block, '~~~sh title\npwd\n~~~', '- [x] 验收'].join('\n\n'))
  const schema = projection.document.type.schema
  const clipboard = document.createElement('div')
  clipboard.append(DOMSerializer.fromSchema(schema).serializeFragment(projection.document.content))
  const pasted = DOMParser.fromSchema(schema).parse(clipboard)
  expect(pasted.child(0).attrs.markdown).toBe('![截图](/image.png)')
  expect(pasted.child(1).attrs.payload).toBe(payload)
  expect(pasted.child(2).attrs).toMatchObject({lang: 'sh', meta: 'title'})
  expect(pasted.child(3).firstChild?.attrs.checked).toBe(true)
})

it('只在闭合的顶层围栏展示转发动作', () => {
  const blocks = (body: string) => parseNoteMarkdown(body).children.flatMap(item =>
    item.type === 'code' ? forwardBlock(body, item) ?? [] : [],
  )
  expect(blocks(block)[0]?.payload).toBe(payload)
  const legacyPayload = payload.replace(/}$/, ',"scheme":"https","path":"/admin"}')
  const legacy = blocks(block.replace(payload, legacyPayload))[0]
  expect(legacy?.payload).toBe(legacyPayload)
  expect(serializeForwardBlock(legacy!.spec)).not.toMatch(/"(scheme|path)"/)
  expect(blocks(block.replace(/\n/g, '\r\n'))[0]?.payload).toBe(payload)
  expect(blocks('> ' + block.replace(/\n/g, '\n> '))).toEqual([])
  expect(blocks('````text\n' + block + '\n````')).toEqual([])
  expect(blocks(block.slice(0, -3))).toEqual([])
  expect(blocks(block.replace('"version":1', '"version":2'))).toEqual([])
})
