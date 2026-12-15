export const codingAgentCommands = ['plan', 'goal', 'mcp', 'compact', 'persistent'] as const
export type CodingAgentSlashCommand = typeof codingAgentCommands[number]

// 保留发送时的前缀命令格式。行内命令由用户在候选菜单里明确选中。
export function parseCodingAgentCommand(text: string): { name: string; argument: string; known: boolean } | undefined {
  const match = /^\/([a-z]+)(?:[ \t]+([^\r\n]*))?$/.exec(text)
  if (!match) {
    const mode = /^\/(persistent)[ \t\r\n]+([\s\S]*)$/.exec(text) ?? /^\/(plan|goal)[ \t]+([\s\S]+)$/.exec(text)
    return mode ? { name: mode[1], argument: mode[2].trim(), known: true } : undefined
  }
  return { name: match[1], argument: (match[2] ?? '').trim(), known: codingAgentCommands.some((name) => name === match[1]) }
}

export function suggestedCodingAgentCommands(query: string): CodingAgentSlashCommand[] {
  return codingAgentCommands.filter(name => name.startsWith(query))
}

export interface CodingAgentInputTrigger {
  kind: 'command' | 'skill'
  start: number
  end: number
  caret: number
  query: string
  fragment: string
}

function insideCode(text: string, start: number) {
  const lines = text.slice(0, start).split('\n')
  const line = lines.pop() ?? ''
  let fence: string | undefined
  for (const previous of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(previous)
    if (!marker) continue
    if (!fence) fence = marker[1]
    else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined
  }
  if (fence || /^ {0,3}(?:`{3,}|~{3,})/.test(line)) return true
  let delimiter: string | undefined
  for (const match of line.matchAll(/(?<!\\)`+/g)) {
    if (!delimiter) delimiter = match[0]
    else if (delimiter === match[0]) delimiter = undefined
  }
  return delimiter !== undefined
}

export function codingAgentTriggerAt(text: string, selectionStart: number, selectionEnd = selectionStart, fragmentEnd?: number): CodingAgentInputTrigger | undefined {
  if (selectionStart !== selectionEnd || selectionStart < 1 || selectionStart > text.length) return
  const prefix = /(?:^|\s)([/@])([^\s]*)$/u.exec(text.slice(0, selectionStart))
  if (!prefix) return
  const [, symbol, query] = prefix
  const start = selectionStart - 1 - query.length
  const kind = symbol === '/' ? 'command' : 'skill'
  const end = fragmentEnd ?? start + (/^\S*/u.exec(text.slice(start))?.[0].length ?? 0)
  if (end < selectionStart || end > text.length) return
  const fragment = text.slice(start, end), token = fragment.slice(1)
  if (!(kind === 'command' ? /^[a-z]*$/ : /^[\p{L}\p{N}\p{M}_.-]*$/u).test(token) || insideCode(text, start)) return
  return { kind, start, end, caret: selectionStart, query, fragment }
}

export function removeCodingAgentTrigger(text: string, trigger: CodingAgentInputTrigger) {
  const before = text.slice(0, trigger.start)
  const after = text.slice(trigger.end)
  // 仅去掉命令与相邻的一个多余空格，保留各行和正文缩进。
  if (!after) {
    const value = before.replace(/[ \t]$/, '')
    return { text: value, caret: value.length }
  }
  const trimSeparator = !before || /\s$/u.test(before)
  return { text: before + (trimSeparator ? after.replace(/^[ \t]/, '') : after), caret: before.length }
}
