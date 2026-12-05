import type { CodeSnippetInput, SnippetShell } from '#entities/snippet'

export const blankSnippet: CodeSnippetInput = {
  group_id: '',
  name: '',
  description: '',
  command: '',
  tags: [],
  shell: 'any',
  favorite: false,
}

export const snippetShells: SnippetShell[] = ['any', 'sh', 'bash', 'zsh', 'powershell', 'cmd']
