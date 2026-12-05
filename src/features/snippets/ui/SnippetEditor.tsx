import { Button, Input, Popconfirm, Select, Tag, Tooltip } from 'antd'
import { ArrowLeft, Braces, Code2, Plus, Save, Star, Tags, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { ConnectionActionButton, CustomSelect, customSelectStyles, DisclosureIcon, EditorModeContext, uiStyles } from '#shared/ui'
import { normalizeSnippetTags, type CodeSnippetGroup, type CodeSnippetInput, type SnippetShell } from '#entities/snippet'
import styles from './SnippetManagementWorkspace.module.scss'

export function SnippetEditor({
  form,
  groups,
  editingId,
  editingName,
  actionBusy,
  dirty,
  canSave,
  riskReasons,
  variables,
  shellOptions,
  tagOptions,
  onFormChange,
  onCreateGroup,
  onBack,
  onSave,
  onDelete,
  standalone = false,
}: {
  form: CodeSnippetInput
  groups: Pick<CodeSnippetGroup, 'id' | 'name'>[]
  editingId: string | null
  editingName?: string
  actionBusy: boolean
  dirty: boolean
  canSave: boolean
  riskReasons: string[]
  variables: string[]
  shellOptions: Array<{ value: SnippetShell; label: string }>
  tagOptions: Array<{ value: string; label: string }>
  onFormChange: (form: CodeSnippetInput) => void
  onCreateGroup: (name: string) => Promise<Pick<CodeSnippetGroup, 'id' | 'name'> | undefined>
  onBack: () => void
  onSave: () => void
  onDelete: () => void
  standalone?: boolean
}) {
  const { t } = useTranslation()
  const risky = riskReasons.length > 0
  const editorScrollRef = useRef<HTMLDivElement>(null)
  const commandInputRef = useRef<TextAreaRef>(null)
  const commandSelectionRef = useRef({ start: form.command.length, end: form.command.length })
  const [variableHelperOpen, setVariableHelperOpen] = useState(false)
  const [variableName, setVariableName] = useState('')
  const [groupCreatorOpen, setGroupCreatorOpen] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [creatingGroup, setCreatingGroup] = useState(false)
  const normalizedVariableName = variableName.trim()
  const variableNameValid = /^[a-zA-Z_][\w.-]{0,63}$/.test(normalizedVariableName)
  const normalizedGroupName = groupName.trim().replace(/\s+/g, ' ')
  const displayName = form.name.trim()
    || editingName?.trim()
    || t(editingId ? 'snippets.editor' : 'snippets.newSnippet')

  const createGroup = async () => {
    if (!normalizedGroupName || creatingGroup) return
    setCreatingGroup(true)
    try {
      const group = await onCreateGroup(normalizedGroupName)
      if (!group) return
      onFormChange({ ...form, group_id: group.id })
      setGroupName('')
      setGroupCreatorOpen(false)
    } finally {
      setCreatingGroup(false)
    }
  }

  useEffect(() => {
    if (!variableHelperOpen) return

    const frame = requestAnimationFrame(() => {
      const container = editorScrollRef.current
      if (!container) return
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      container.scrollTo({
        top: container.scrollHeight,
        behavior: reduceMotion ? 'auto' : 'smooth',
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [variableHelperOpen])

  const rememberCommandSelection = (target: HTMLTextAreaElement) => {
    commandSelectionRef.current = {
      start: target.selectionStart,
      end: target.selectionEnd,
    }
  }

  const insertVariable = (name: string) => {
    const normalizedName = name.trim()
    if (!/^[a-zA-Z_][\w.-]{0,63}$/.test(normalizedName)) return

    const token = `{{${normalizedName}}}`
    const start = Math.min(commandSelectionRef.current.start, form.command.length)
    const end = Math.min(commandSelectionRef.current.end, form.command.length)
    const command = `${form.command.slice(0, start)}${token}${form.command.slice(end)}`
    const nextCaret = start + token.length
    onFormChange({ ...form, command })
    commandSelectionRef.current = { start: nextCaret, end: nextCaret }
    setVariableName('')

    requestAnimationFrame(() => {
      commandInputRef.current?.focus()
      const nativeElement = commandInputRef.current?.nativeElement
      const textarea = nativeElement instanceof HTMLTextAreaElement
        ? nativeElement
        : nativeElement?.querySelector('textarea')
      textarea?.setSelectionRange(nextCaret, nextCaret)
    })
  }

  const content = (
    <section className="snippet-management-editor">
      <header className="snippet-management-editor-head">
        <div className="snippet-editor-identity">
          <Button
            type="text"
            className="snippet-editor-back"
            aria-label={t('snippets.backToList')}
            icon={<ArrowLeft size={16} aria-hidden="true" />}
            onClick={onBack}
          >
            {t('snippets.backToList')}
          </Button>
          <span className="snippet-editor-identity-icon"><Code2 size={18} aria-hidden="true" /></span>
          <EditorModeContext
            className="snippet-editor-context"
            mode={editingId ? 'edit' : 'create'}
            label={t(editingId ? 'app.edit' : 'app.add')}
            title={(
              <Tooltip title={displayName} rootClassName={uiStyles.tooltip}>
                <h2>{displayName}</h2>
              </Tooltip>
            )}
          />
        </div>
        <div className="snippet-editor-status">
          {dirty ? <Tag className="snippet-dirty-tag">{t('snippets.unsaved')}</Tag> : null}
          <Tooltip title={form.favorite ? t('snippets.unfavorite') : t('snippets.favorite')}>
            <Button
              type="text"
              className={`snippet-favorite-toggle ${form.favorite ? 'is-active' : ''}`}
              aria-label={form.favorite ? t('snippets.unfavorite') : t('snippets.favorite')}
              aria-pressed={form.favorite}
              icon={<Star size={16} fill={form.favorite ? 'currentColor' : 'none'} />}
              onClick={() => onFormChange({ ...form, favorite: !form.favorite })}
            />
          </Tooltip>
        </div>
      </header>
      <div ref={editorScrollRef} className="snippet-management-editor-scroll">
        <section className="snippet-editor-section snippet-editor-basics">
          <div className="snippet-editor-section-head">
            <div>
              <h3>{t('snippets.basic')}</h3>
              <span>{t('snippets.basicHint')}</span>
            </div>
          </div>
          <div className="snippet-editor-form-grid">
            <Field
              id="snippet-name"
              label={t('snippets.name')}
              value={form.name}
              onChange={(name) => onFormChange({ ...form, name })}
            />
            <CustomSelect
              id="snippet-shell"
              label={t('snippets.shellLabel')}
              value={form.shell}
              options={shellOptions}
              onChange={(shell) => onFormChange({ ...form, shell: shell as SnippetShell })}
            />
            <div className={`${uiStyles.field} field snippet-editor-group-field snippet-editor-wide-field`}>
              <span className={`${uiStyles['field-label']} field-label`}>{t('snippets.group')}</span>
              <div className="snippet-editor-group-control">
                <Select
                  value={form.group_id}
                  className={`${customSelectStyles.select} termous-select`}
                  classNames={{ popup: { root: `${customSelectStyles['select-popup']} termous-select-popup` } }}
                  options={[
                    { value: '', label: t('snippets.ungrouped') },
                    ...groups.map((group) => ({ value: group.id, label: group.name })),
                  ]}
                  onChange={(group_id) => onFormChange({ ...form, group_id })}
                />
                <Tooltip title={t('snippets.addGroup')}>
                  <Button
                    aria-label={t('snippets.addGroup')}
                    icon={<Plus size={15} />}
                    onClick={() => setGroupCreatorOpen((open) => !open)}
                  />
                </Tooltip>
              </div>
            </div>
            {groupCreatorOpen ? (
              <div className="snippet-editor-group-create">
                <Input
                  autoFocus
                  value={groupName}
                  maxLength={64}
                  placeholder={t('snippets.groupNamePlaceholder')}
                  disabled={creatingGroup}
                  onChange={(event) => setGroupName(event.target.value)}
                  onPressEnter={() => void createGroup()}
                />
                <Button
                  type="primary"
                  loading={creatingGroup}
                  disabled={!normalizedGroupName}
                  onClick={() => void createGroup()}
                >
                  {t('app.create')}
                </Button>
                <Button
                  type="text"
                  disabled={creatingGroup}
                  onClick={() => {
                    setGroupCreatorOpen(false)
                    setGroupName('')
                  }}
                >
                  {t('app.cancel')}
                </Button>
              </div>
            ) : null}
            <label className={`${uiStyles.field} field snippet-editor-wide-field`}>
              <span className={`${uiStyles['field-label']} field-label`}>{t('snippets.description')}</span>
              <Input.TextArea
                id="snippet-description"
                value={form.description}
                autoSize={{ minRows: 2, maxRows: 4 }}
                placeholder={t('snippets.descriptionPlaceholder')}
                onChange={(event) => onFormChange({ ...form, description: event.target.value })}
              />
            </label>
            <label className={`${uiStyles.field} field snippet-editor-wide-field snippet-tags-field`}>
              <span className={`${uiStyles['field-label']} field-label`}>{t('snippets.tags')}</span>
              <Select
                id="snippet-tags"
                mode="tags"
                value={form.tags}
                allowClear
                tokenSeparators={[',']}
                classNames={{ popup: { root: `${customSelectStyles['select-popup']} termous-select-popup` } }}
                className={`${customSelectStyles.select} termous-select`}
                optionLabelProp="value"
                placeholder={t('snippets.tagsPlaceholder')}
                options={tagOptions}
                onChange={(tags) => onFormChange({ ...form, tags: normalizeSnippetTags(tags) })}
              />
            </label>
          </div>
        </section>
        <section className="snippet-editor-section snippet-editor-command-section">
          <div className="snippet-editor-section-head">
            <div>
              <h3>{t('snippets.command')}</h3>
              <span>{t('snippets.commandHint')}</span>
            </div>
            <Tag className="snippet-shell-tag">{t(`snippets.shell.${form.shell || 'any'}`)}</Tag>
          </div>
          <Input.TextArea
            ref={commandInputRef}
            id="snippet-command"
            className="snippet-command-input"
            value={form.command}
            rows={11}
            spellCheck={false}
            placeholder={t('snippets.commandPlaceholder')}
            onChange={(event) => onFormChange({ ...form, command: event.target.value })}
            onSelect={(event) => rememberCommandSelection(event.currentTarget)}
          />
          <div className="snippet-command-insights">
            <div className="snippet-command-insight is-variables">
              <Tags size={14} aria-hidden="true" />
              <span>{t('snippets.variables')}</span>
              {variables.length > 0 ? (
                <div className="snippet-command-variable-list">
                  {variables.map((variable) => (
                    <Tooltip key={variable} title={t('snippets.insertVariableAgain')}>
                      <button type="button" onClick={() => insertVariable(variable)}>
                        <code>{`{{${variable}}}`}</code>
                      </button>
                    </Tooltip>
                  ))}
                </div>
              ) : <small>{t('snippets.noVariables')}</small>}
              <Button
                type="text"
                className={`snippet-variable-toggle ${variableHelperOpen ? 'is-active' : ''}`}
                icon={variableHelperOpen ? <DisclosureIcon expanded direction="down" /> : <Plus size={13} />}
                aria-expanded={variableHelperOpen}
                onClick={() => setVariableHelperOpen((open) => !open)}
              >
                {t('snippets.addVariable')}
              </Button>
            </div>
            <div className={`snippet-command-insight is-risk ${risky ? 'is-detected' : ''}`}>
              <TriangleAlert size={14} aria-hidden="true" />
              <span>{risky ? t('snippets.riskDetected') : t('snippets.noRiskDetected')}</span>
              {risky ? (
                <Tooltip title={riskReasons.map((reason) => t(`snippets.riskReasons.${reason}`)).join(' · ')}>
                  <small>{t('snippets.riskCount', { count: riskReasons.length })}</small>
                </Tooltip>
              ) : null}
            </div>
          </div>
          {variableHelperOpen ? (
            <div className="snippet-variable-helper">
              <div className="snippet-variable-helper-copy">
                <span className="snippet-variable-helper-icon"><Braces size={16} aria-hidden="true" /></span>
                <div>
                  <strong>{t('snippets.variableHelperTitle')}</strong>
                  <span>{t('snippets.variableHelperDescription')}</span>
                </div>
              </div>
              <div className="snippet-variable-examples" aria-label={t('snippets.variableSyntax')}>
                <span>{t('snippets.variableSyntax')}</span>
                <code>{'{{variable}}'}</code>
                <span>{t('snippets.variableExample')}</span>
                <code>{'tail -n {{lines}} "{{file}}"'}</code>
              </div>
              <div className="snippet-variable-compose">
                <Input
                  value={variableName}
                  prefix="{{"
                  suffix="}}"
                  status={normalizedVariableName && !variableNameValid ? 'error' : undefined}
                  placeholder={t('snippets.variableNamePlaceholder')}
                  aria-label={t('snippets.variableName')}
                  onChange={(event) => setVariableName(event.target.value)}
                  onPressEnter={() => insertVariable(variableName)}
                />
                <Button
                  className="snippet-variable-insert"
                  disabled={!variableNameValid}
                  icon={<Plus size={14} />}
                  onClick={() => insertVariable(variableName)}
                >
                  {t('snippets.insertVariable')}
                </Button>
              </div>
              <small className={normalizedVariableName && !variableNameValid ? 'is-invalid' : ''}>
                {normalizedVariableName && !variableNameValid
                  ? t('snippets.invalidVariableName')
                  : t('snippets.variableNameHint')}
              </small>
            </div>
          ) : null}
        </section>
      </div>
      <footer className="snippet-management-editor-footer">
        {editingId ? (
          <Popconfirm
            title={t('app.confirmDelete')}
            description={t('snippets.deleteHint')}
            okText={t('app.delete')}
            cancelText={t('app.cancel')}
            disabled={actionBusy}
            onConfirm={onDelete}
          >
            <Button danger disabled={actionBusy} icon={<Trash2 size={15} />}>
              {t('app.delete')}
            </Button>
          </Popconfirm>
        ) : null}
        <ConnectionActionButton
          className="snippet-save-button"
          disabled={actionBusy || !canSave || !dirty}
          loading={actionBusy}
          icon={editingId ? <Save size={15} /> : <Plus size={15} />}
          onClick={onSave}
        >
          {t(editingId ? 'app.save' : 'app.create')}
        </ConnectionActionButton>
      </footer>
    </section>
  )
  return standalone ? <div className={styles['standalone-editor'] + ' ' + styles['workspace-root']}>{content}</div> : content
}

function Field({
  id,
  label,
  value,
  onChange,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className={`${uiStyles.field} field`}>
      <span className={`${uiStyles['field-label']} field-label`}>{label}</span>
      <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}
