import { AlertTriangle, Check, ChevronLeft, Search } from 'lucide-react'
import { Input, Tooltip } from 'antd'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { uiStyles } from '#shared/ui'
import type { AgentWorkspaceModelOption } from '../model/types.ts'
import { agentModelPickerItem, type AgentModelPickerItem, type AgentModelPickerState } from '../model/agentModelPicker.ts'
import { AgentModelDetails } from './AgentModelDetails.tsx'
import styles from './AgentResponseOptionsMenu.module.scss'
import {
  AgentVirtualModelList,
  type AgentModelGroup,
} from './AgentVirtualModelList.tsx'

export function AgentModelPickerPane({
  selection,
  onBack,
  onChange,
}: {
  selection: AgentModelPickerState
  onBack: () => void
  onChange: (modelId: string) => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [detailsModelId, setDetailsModelId] = useState<string>()
  const activeDetailsModelIdRef = useRef<string | undefined>(undefined)
  const { options, selected, retainedSelection } = selection
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filteredModels = useMemo(() => {
    if (!normalizedQuery) return options
    const tokens = normalizedQuery.split(/\s+/)
    return options.filter((model) => {
      const searchable = `${model.remote_model_id} ${model.display_name} ${model.provider_name}`
        .toLocaleLowerCase()
      return tokens.every((token) => searchable.includes(token))
    })
  }, [options, normalizedQuery])
  const groups = useMemo(() => groupModels(filteredModels), [filteredModels])
  const showSearch = options.length > 8 || query.length > 0
  const closeDetails = () => {
    activeDetailsModelIdRef.current = undefined
    setDetailsModelId(undefined)
  }
  const renderOption = (item: AgentModelPickerItem, position?: number, total?: number) => {
    const runnable = item.model?.runnable === true && !item.unavailableReason
    const status = item.unavailableReason ? t(`agent.header.modelUnavailableReason.${item.unavailableReason}`) : undefined
    return <Tooltip
      title={<AgentModelDetails item={item} />}
      placement="leftTop"
      trigger={['hover', 'focus']}
      open={detailsModelId === item.id}
      destroyOnHidden
      mouseEnterDelay={0.25}
      mouseLeaveDelay={0.16}
      zIndex={3500}
      classNames={{ root: `${uiStyles.tooltip} termous-tooltip ${styles['detail-tooltip']}` }}
      onOpenChange={(nextOpen) => {
        setDetailsModelId((current) => nextOpen
          ? activeDetailsModelIdRef.current === item.id ? item.id : current
          : current === item.id ? undefined : current)
      }}
    >
      <span className={styles['model-option-trigger']}
        onMouseEnter={() => { activeDetailsModelIdRef.current = item.id }}
        onMouseLeave={() => { if (activeDetailsModelIdRef.current === item.id) activeDetailsModelIdRef.current = undefined }}>
        <button type="button" role="menuitemradio"
          aria-checked={item.id === selected?.id}
          aria-disabled={!runnable}
          aria-posinset={position}
          aria-setsize={total}
          aria-label={status ? `${item.name} · ${status}` : item.name}
          className={styles['option-row']}
          data-pane-focus={!showSearch ? 'true' : undefined}
          onFocus={() => { activeDetailsModelIdRef.current = item.id }}
          onBlur={() => { if (activeDetailsModelIdRef.current === item.id) activeDetailsModelIdRef.current = undefined }}
          onClick={() => { if (runnable) onChange(item.id) }}>
          <span className={styles['model-name']}>{item.name}</span>
          {status ? <span className={styles['model-status']}>{status}</span> : null}
          {!runnable ? <AlertTriangle size={13} aria-hidden="true" /> : null}
          {item.id === selected?.id ? <Check size={14} aria-hidden="true" /> : null}
        </button>
      </span>
    </Tooltip>
  }

  return (
    <div className={styles['model-pane']} role="menu" aria-label={t('agent.header.model')}>
      <button
        type="button"
        className={styles['pane-back']}
        onClick={onBack}
      >
        <ChevronLeft size={13} aria-hidden="true" />
        <span>{t('agent.header.model')}</span>
      </button>
      {retainedSelection ? (
        <div className={styles['retained-model']} role="group" aria-label={t('agent.composer.currentModelSelection')}>
          <div className={styles['group-label']}>{t('agent.composer.currentModelSelection')}</div>
          {renderOption(retainedSelection)}
        </div>
      ) : null}
      {showSearch ? (
        <Input
          allowClear
          value={query}
          className={styles.search}
          prefix={<Search size={13} aria-hidden="true" />}
          placeholder={t('agent.composer.modelSearch')}
          aria-label={t('agent.composer.modelSearch')}
          data-pane-focus
          onChange={(event) => {
            setQuery(event.target.value)
            closeDetails()
          }}
        />
      ) : null}
      {groups.length > 0 ? (
        <AgentVirtualModelList
          groups={groups}
          selectedModelId={selected?.id}
          resetToStart={Boolean(normalizedQuery)}
          onScroll={closeDetails}
          renderModel={(model, position, total) => renderOption(agentModelPickerItem(model), position, total)}
        />
      ) : (
        <div className={styles['model-empty']}>{t(normalizedQuery ? 'agent.composer.noMatchingModels' : 'agent.composer.noConfiguredModels')}</div>
      )}
    </div>
  )
}

function groupModels(models: AgentWorkspaceModelOption[]) {
  const groups = new Map<string, AgentModelGroup>()
  for (const model of models) {
    const current = groups.get(model.provider_id)
    if (current) {
      current.models.push(model)
    } else {
      groups.set(model.provider_id, {
        key: model.provider_id,
        label: model.provider_name,
        models: [model],
      })
    }
  }
  return [...groups.values()]
}
