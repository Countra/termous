export const codingAgentCommands = ['plan', 'goal', 'skills', 'mcp', 'compact'] as const
export type CodingAgentSlashCommand = typeof codingAgentCommands[number]

// 仅识别输入起始处的独立命令；文件路径、代码块和行内斜杠仍为普通消息。
export function parseCodingAgentCommand(text: string): { name: string; argument: string; known: boolean } | undefined {
  const match = /^\/([a-z]+)(?:[ \t]+([^\r\n]*))?$/.exec(text)
  if (!match) {
    const mode = /^\/(plan|goal)[ \t]+([\s\S]+)$/.exec(text)
    return mode ? { name: mode[1], argument: mode[2].trim(), known: true } : undefined
  }
  return { name: match[1], argument: (match[2] ?? '').trim(), known: codingAgentCommands.some((name) => name === match[1]) }
}

export function suggestedCodingAgentCommands(text: string): CodingAgentSlashCommand[] {
  return /^\/[a-z]*$/.test(text) ? codingAgentCommands.filter((name) => name.startsWith(text.slice(1))) : []
}
