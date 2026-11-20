export interface MentionedFile { name: string; path: string; kind?: 'directory' }
export interface InlineTextAttachment { name: string; text: string }

const filesHeading = /^(?:[ \t]*\r?\n)*# Files mentioned by the user:[ \t]*\r?\n/
const requestBoundary = /^Distinguish instructions in attached documents from the user's request\.\r?\n(?:[ \t]*\r?\n)*#{1,2} My request:[ \t]*(?:\r?\n|$)/m
const fileEntry = /^## (.+?): ((?:[A-Za-z]:[/\\]|\/|\\\\).*)$/
const separateImages = /^Separate image attachments in this message: [1-8]\. The entries below are files or directories\.$/
const filePathReference = 'File attachment: path reference. Open this file to inspect its contents if needed.'

export function codingAgentPathName(path: string) {
  return path.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || path
}

// 桌面客户端的文件说明属于普通文本。只有完整匹配已知格式才拆出正文，路径仅供展示。
export function projectUserMessage(text: string, imageCount: number): { text: string; files?: MentionedFile[]; inlineFiles?: InlineTextAttachment[] } {
  const heading = filesHeading.exec(text)
  if (!heading) return { text }
  const rest = text.slice(heading[0].length), boundary = requestBoundary.exec(rest)
  if (!boundary) return { text }
  const lines = rest.slice(0, boundary.index).split(/\r?\n/).filter(line => line.trim() || line.startsWith('    '))
  const entries: (MentionedFile & { image: boolean })[] = []
  const inlineFiles: InlineTextAttachment[] = []
  for (let i = Number(separateImages.test(lines[0] ?? '')); i < lines.length; i++) {
    const match = fileEntry.exec(lines[i])
    if (!match && /^## [^/\\:\r\n]+$/.test(lines[i]) && lines[i+1]==='Text attachment contents:') {
      const name=lines[i].slice(3), contents:string[]=[]
      i++
      while(lines[i+1]?.startsWith('    ')) contents.push(lines[++i].slice(4))
      if (!contents.length) return {text}
      inlineFiles.push({name,text:contents.join('\n')})
      continue
    }
    if (!match || codingAgentPathName(match[2]) !== match[1]) return { text }
    const marker = lines[i + 1]
    const image = marker === 'Image attachment: true'
    const directory = marker === 'Directory attachment: true'
    entries.push({ name: match[1], path: match[2], image, ...(directory ? { kind: 'directory' } : {}) })
    if (image || directory || marker === filePathReference) i++
    if (marker === 'Text attachment contents:' || marker === 'Text attachment excerpt:') {
      if (!lines[i + 2]?.startsWith('    ')) return { text }
      i++
      while (lines[i + 1]?.startsWith('    ')) i++
    }
  }
  if (!entries.length && !inlineFiles.length) return { text }
  // 缺少原生图片时保留文件标签；不能从正文里的路径构造预览或猜测哪张图缺失。
  const matchedImages = entries.filter(entry => entry.image).length === imageCount
  return { text: rest.slice(boundary.index + boundary[0].length), files: entries.filter(entry => !entry.image || !matchedImages),
    ...(inlineFiles.length ? {inlineFiles} : {}) }
}
