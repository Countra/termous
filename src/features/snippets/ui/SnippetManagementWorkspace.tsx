import { Button, Modal, Tooltip } from 'antd'
import {
  FileCode2,
  Folder,
  FolderCog,
  Plus,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionActionButton, DisclosureIcon, GroupManagerModal } from '#shared/ui'
import type { GroupReorderItem } from '#shared/model'
import {
  analyzeSnippetRisk,
  extractSnippetVariables,
  normalizeSnippetInput,
  snippetToInput,
  type CodeSnippet,
  type CodeSnippetGroup,
  type CodeSnippetInput,
} from '#entities/snippet'
import {
  SnippetFilterBar,
  SnippetList,
} from './SnippetCatalog'
import {
  buildSnippetTags,
  filterSnippets,
  type SnippetCatalogFilter,
} from '../model/snippetCatalogUtils.ts'
import type { SnippetManagementData } from '../model/types.ts'
import { blankSnippet, snippetShells } from '../model/editorDefaults'
import { SnippetEditor } from './SnippetEditor'
import styles from './SnippetManagementWorkspace.module.scss'

export interface SnippetManagementWorkspaceProps {
  data: SnippetManagementData
  actionBusy: boolean
  onDirtyChange?: (dirty: boolean) => void
  onSave: (id: string | null, input: CodeSnippetInput) => Promise<CodeSnippet | undefined>
  onDelete: (id: string) => Promise<boolean | undefined>
  onCreateGroup: (name: string) => Promise<CodeSnippetGroup | undefined>
  onRenameGroup: (id: string, name: string) => Promise<CodeSnippetGroup | undefined>
  onDeleteGroup: (id: string) => Promise<void>
  onReorderGroups: (items: GroupReorderItem[]) => Promise<CodeSnippetGroup[] | undefined>
}

type SnippetView = 'library' | 'editor'
type SnippetIntent = { type: 'select'; id: string } | { type: 'create' }

export function SnippetManagementWorkspace({
  data,
  actionBusy,
  onDirtyChange,
  onSave,
  onDelete,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onReorderGroups,
}: SnippetManagementWorkspaceProps) {
  const { t } = useTranslation()
  const onDirtyChangeRef = useRef(onDirtyChange)
  onDirtyChangeRef.current = onDirtyChange
  const initialSnippet = data.snippets[0]
  const initialForm = initialSnippet ? snippetToInput(initialSnippet) : blankSnippet
  const [filter, setFilter] = useState<SnippetCatalogFilter>('all')
  const [query, setQuery] = useState('')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [selectedGroupId, setSelectedGroupId] = useState('')
  const [groupManagerOpen, setGroupManagerOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(initialSnippet?.id ?? null)
  const [form, setForm] = useState<CodeSnippetInput>(initialForm)
  const [baseline, setBaseline] = useState<CodeSnippetInput>(initialForm)
  const [activeView, setActiveView] = useState<SnippetView>('library')
  const [pendingIntent, setPendingIntent] = useState<SnippetIntent | null>(null)
  const editing = data.snippets.find((snippet) => snippet.id === editingId)
  const groupItemCounts = useMemo(() => data.snippets.reduce<Record<string, number>>((counts, snippet) => {
    if (snippet.group_id) counts[snippet.group_id] = (counts[snippet.group_id] ?? 0) + 1
    return counts
  }, {}), [data.snippets])

  const availableTags = useMemo(() => buildSnippetTags(data.snippets), [data.snippets])
  const filteredSnippets = useMemo(
    () => filterSnippets(data.snippets, { filter, query, selectedTags, groupId: selectedGroupId }),
    [data.snippets, filter, query, selectedGroupId, selectedTags],
  )
  const shellOptions = useMemo(
    () => snippetShells.map((shell) => ({ value: shell, label: t(`snippets.shell.${shell}`) })),
    [t],
  )
  const tagOptions = useMemo(
    () => availableTags.map((tag) => ({ value: tag.label, label: `${tag.label} (${tag.count})` })),
    [availableTags],
  )
  const normalizedForm = useMemo(() => normalizeSnippetInput(form), [form])
  const normalizedBaseline = useMemo(() => normalizeSnippetInput(baseline), [baseline])
  const dirty = useMemo(
    () => JSON.stringify(normalizedForm) !== JSON.stringify(normalizedBaseline),
    [normalizedBaseline, normalizedForm],
  )
  const risk = useMemo(() => analyzeSnippetRisk(normalizedForm.command), [normalizedForm.command])
  const variables = useMemo(() => extractSnippetVariables(normalizedForm.command), [normalizedForm.command])
  const canSave = Boolean(normalizedForm.name && normalizedForm.command)

  useLayoutEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => () => {
    onDirtyChangeRef.current?.(false)
  }, [])

  useEffect(() => {
    if (!selectedGroupId || selectedGroupId === '__ungrouped__') return
    if (!data.snippetGroups.some((group) => group.id === selectedGroupId)) {
      setSelectedGroupId('')
    }
  }, [data.snippetGroups, selectedGroupId])

  useEffect(() => {
    if (!editing || dirty) return
    const next = snippetToInput(editing)
    setForm(next)
    setBaseline(next)
  }, [dirty, editing])

  const applyIntent = (intent: SnippetIntent) => {
    if (intent.type === 'create') {
      setEditingId(null)
      setForm(blankSnippet)
      setBaseline(blankSnippet)
      setActiveView('editor')
      return
    }
    const snippet = data.snippets.find((item) => item.id === intent.id)
    if (!snippet) return
    const next = snippetToInput(snippet)
    setEditingId(snippet.id)
    setForm(next)
    setBaseline(next)
    setActiveView('editor')
  }

  const requestIntent = (intent: SnippetIntent) => {
    if (dirty) {
      setPendingIntent(intent)
      return
    }
    applyIntent(intent)
  }

  const clearFilters = () => {
    setFilter('all')
    setQuery('')
    setSelectedTags([])
    setSelectedGroupId('')
  }

  const save = async () => {
    if (!canSave || actionBusy) return
    const targetId = editingId
    const saved = await onSave(targetId, normalizedForm)
    if (!saved) return
    if (targetId) {
      const savedForm = snippetToInput(saved)
      setForm(savedForm)
      setBaseline(savedForm)
      return
    }
    setForm(blankSnippet)
    setBaseline(blankSnippet)
    setActiveView('library')
  }

  const remove = async () => {
    if (!editingId || actionBusy) return
    const currentIndex = data.snippets.findIndex((snippet) => snippet.id === editingId)
    const nextSnippet = data.snippets[currentIndex + 1] ?? data.snippets[currentIndex - 1]
    const deleted = await onDelete(editingId)
    if (!deleted) return
    if (nextSnippet) applyIntent({ type: 'select', id: nextSnippet.id })
    else applyIntent({ type: 'create' })
  }

  return (
    <section
      className={`snippets-workspace is-${activeView} ${styles['workspace-root']}`}
      data-tour="snippets-workspace"
    >
      <SnippetLibrary
        snippets={data.snippets}
        groups={data.snippetGroups}
        filteredSnippets={filteredSnippets}
        editingId={editingId}
        filter={filter}
        query={query}
        selectedTags={selectedTags}
        selectedGroupId={selectedGroupId}
        availableTags={availableTags}
        onFilterChange={setFilter}
        onQueryChange={setQuery}
        onSelectedTagsChange={setSelectedTags}
        onSelectedGroupChange={setSelectedGroupId}
        onClearFilters={clearFilters}
        onCreate={() => requestIntent({ type: 'create' })}
        onManageGroups={() => setGroupManagerOpen(true)}
        onSelect={(id) => requestIntent({ type: 'select', id })}
      />
      <SnippetEditor
        key={editingId ?? 'new'}
        form={form}
        groups={data.snippetGroups}
        editingId={editingId}
        editingName={editing?.name}
        actionBusy={actionBusy}
        dirty={dirty}
        canSave={canSave}
        riskReasons={risk.reasons}
        variables={variables}
        shellOptions={shellOptions}
        tagOptions={tagOptions}
        onFormChange={setForm}
        onCreateGroup={onCreateGroup}
        onBack={() => setActiveView('library')}
        onSave={() => void save()}
        onDelete={() => void remove()}
      />
      <GroupManagerModal
        open={groupManagerOpen}
        groups={data.snippetGroups}
        actionBusy={actionBusy}
        title={t('snippets.manageGroups')}
        addLabel={t('snippets.addGroup')}
        namePlaceholder={t('snippets.groupNamePlaceholder')}
        emptyLabel={t('snippets.noGroups')}
        deleteTitle={t('snippets.deleteGroupTitle')}
        deleteDescription={t('snippets.deleteGroupHint')}
        saveLabel={t('app.save')}
        cancelLabel={t('app.cancel')}
        editLabel={t('app.edit')}
        deleteLabel={t('app.delete')}
        reorderLabel={t('app.reorder')}
        moveUpLabel={t('app.moveUp')}
        moveDownLabel={t('app.moveDown')}
        itemCounts={groupItemCounts}
        itemCountLabel={(count) => t('snippets.groupItemCount', { count })}
        onClose={() => setGroupManagerOpen(false)}
        onCreate={onCreateGroup}
        onRename={onRenameGroup}
        onDelete={onDeleteGroup}
        onReorder={onReorderGroups}
      />
      <Modal
        centered
        width={420}
        open={Boolean(pendingIntent)}
        rootClassName={styles['workspace-root']}
        title={t('snippets.discardTitle')}
        okText={t('snippets.discard')}
        cancelText={t('app.cancel')}
        okButtonProps={{ danger: true }}
        onCancel={() => setPendingIntent(null)}
        onOk={() => {
          const intent = pendingIntent
          setPendingIntent(null)
          if (intent) applyIntent(intent)
        }}
      >
        <p className="snippet-discard-copy">{t('snippets.discardDescription')}</p>
      </Modal>
    </section>
  )
}

function SnippetLibrary({
  snippets,
  groups,
  filteredSnippets,
  editingId,
  filter,
  query,
  selectedTags,
  selectedGroupId,
  availableTags,
  onFilterChange,
  onQueryChange,
  onSelectedTagsChange,
  onSelectedGroupChange,
  onClearFilters,
  onCreate,
  onManageGroups,
  onSelect,
}: {
  snippets: CodeSnippet[]
  groups: CodeSnippetGroup[]
  filteredSnippets: CodeSnippet[]
  editingId: string | null
  filter: SnippetCatalogFilter
  query: string
  selectedTags: string[]
  selectedGroupId: string
  availableTags: ReturnType<typeof buildSnippetTags>
  onFilterChange: (value: SnippetCatalogFilter) => void
  onQueryChange: (value: string) => void
  onSelectedTagsChange: (value: string[]) => void
  onSelectedGroupChange: (value: string) => void
  onClearFilters: () => void
  onCreate: () => void
  onManageGroups: () => void
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())
  const groupedSnippets = useMemo(() => {
    const groupMap = new Map(groups.map((group) => [group.id, [] as CodeSnippet[]]))
    const ungrouped: CodeSnippet[] = []
    filteredSnippets.forEach((snippet) => {
      const target = groupMap.get(snippet.group_id)
      if (target) target.push(snippet)
      else ungrouped.push(snippet)
    })
    return [
      ...groups.map((group) => ({ id: group.id, name: group.name, snippets: groupMap.get(group.id) ?? [] })),
      { id: '__ungrouped__', name: t('snippets.ungrouped'), snippets: ungrouped },
    ].filter((section) => section.snippets.length > 0)
  }, [filteredSnippets, groups, t])

  const toggleGroup = (id: string) => {
    setCollapsedGroups((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <aside className="snippet-management-library">
      <header className="snippet-management-library-head">
        <div className="snippet-management-title">
          <span className="snippet-management-title-icon"><FileCode2 size={18} aria-hidden="true" /></span>
          <div>
            <h1>{t('snippets.title')}</h1>
            <span>{t('snippets.libraryCount', { count: snippets.length })}</span>
          </div>
        </div>
        <div className="snippet-management-head-actions">
          <Tooltip title={t('snippets.manageGroups')}>
            <Button
              className="snippet-group-manager-trigger"
              aria-label={t('snippets.manageGroups')}
              icon={<FolderCog size={16} />}
              onClick={onManageGroups}
            />
          </Tooltip>
          <ConnectionActionButton className="snippet-create-button" onClick={onCreate} icon={<Plus size={16} />}>
            {t('snippets.add')}
          </ConnectionActionButton>
        </div>
      </header>
      <SnippetFilterBar
        filter={filter}
        query={query}
        selectedTags={selectedTags}
        groups={groups}
        selectedGroupId={selectedGroupId}
        availableTags={availableTags}
        filteredCount={filteredSnippets.length}
        totalCount={snippets.length}
        density="management"
        onFilterChange={onFilterChange}
        onQueryChange={onQueryChange}
        onSelectedTagsChange={onSelectedTagsChange}
        onSelectedGroupChange={onSelectedGroupChange}
        onClear={onClearFilters}
      />
      {filteredSnippets.length === 0 ? (
        <SnippetList
          snippets={[]}
          totalCount={snippets.length}
          density="management"
          selectedId={editingId}
          emptyDescription={t('snippets.empty')}
          noResultsDescription={t('snippets.noFilterResults')}
        />
      ) : (
        <div className="snippet-grouped-list">
          {groupedSnippets.map((section) => {
            const collapsed = collapsedGroups.has(section.id)
            return (
              <section key={section.id} className="snippet-group-section">
                <button
                  type="button"
                  className="snippet-group-section-head"
                  aria-expanded={!collapsed}
                  onClick={() => toggleGroup(section.id)}
                >
                  <DisclosureIcon expanded={!collapsed} />
                  <Folder size={15} />
                  <strong>{section.name}</strong>
                  <span>{section.snippets.length}</span>
                </button>
                {!collapsed ? (
                  <SnippetList
                    snippets={section.snippets}
                    totalCount={section.snippets.length}
                    density="management"
                    selectedId={editingId}
                    emptyDescription={t('snippets.empty')}
                    noResultsDescription={t('snippets.noFilterResults')}
                    onSelect={(snippet) => onSelect(snippet.id)}
                  />
                ) : null}
              </section>
            )
          })}
        </div>
      )}
    </aside>
  )
}
