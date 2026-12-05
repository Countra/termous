import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { analyzeSnippetRisk, extractSnippetVariables, normalizeSnippetInput, type CodeSnippetInput } from '#entities/snippet'
import { blankSnippet, SnippetEditor, snippetShells } from '#features/snippets'
import type { RemoteSnippet, RemoteSnippetGroup } from '../../model/remoteSnippets'

interface Props {
  snippet?: RemoteSnippet
  groups: RemoteSnippetGroup[]
  busy: boolean
  onCreateGroup(name: string): Promise<RemoteSnippetGroup | undefined>
  onBack(): void
  onSave(input: CodeSnippetInput): void
  onDelete(): void
  onDirty(dirty: boolean): void
}

export function RemoteSnippetEditor({ snippet, groups, busy, onCreateGroup, onBack, onSave, onDelete, onDirty }: Props) {
  const { t } = useTranslation()
  const [form, setForm] = useState<CodeSnippetInput>(() => snippet ? normalizeSnippetInput(snippet) : blankSnippet)
  const [baseline] = useState(() => JSON.stringify(normalizeSnippetInput(form)))
  const normalized = useMemo(() => normalizeSnippetInput(form), [form])
  const dirty = JSON.stringify(normalized) !== baseline
  return <SnippetEditor standalone form={form} groups={groups} editingId={snippet?.id ?? null} editingName={snippet?.name}
    actionBusy={busy} dirty={dirty} canSave={Boolean(normalized.name && normalized.command)}
    riskReasons={analyzeSnippetRisk(normalized.command).reasons} variables={extractSnippetVariables(normalized.command)}
    shellOptions={snippetShells.map(shell => ({ value: shell, label: t(`snippets.shell.${shell}`) }))} tagOptions={[]}
    onFormChange={next => {
      setForm(next)
      onDirty(JSON.stringify(normalizeSnippetInput(next)) !== baseline)
    }} onCreateGroup={onCreateGroup} onBack={onBack} onSave={() => onSave(normalized)} onDelete={onDelete} />
}
