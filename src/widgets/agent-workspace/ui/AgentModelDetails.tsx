import { Image } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentModelPickerItem } from '../model/agentModelPicker.ts'
import { AgentModelAvailability } from './AgentModelAvailability.tsx'
import styles from './AgentResponseOptionsMenu.module.scss'

export function AgentModelDetails({ item }: { item: AgentModelPickerItem }) {
  const { t } = useTranslation()
  const model = item.model
  return (
    <div className={styles.details} role="group" aria-label={t('agent.composer.modelDetails')}>
      <strong>{item.name}</strong>
      {item.providerName ? <span>{item.providerName}</span> : null}
      {item.unavailableReason ? <AgentModelAvailability reason={item.unavailableReason} /> : null}
      {item.alias && item.alias !== item.name ? (
        <DetailRow label={t('agent.composer.modelAlias')} value={item.alias} />
      ) : null}
      {model ? <>
        {model.effective_context_window_tokens > 0 ? (
          <DetailRow label={t('agent.composer.contextBudget')} value={model.effective_context_window_tokens.toLocaleString()} />
        ) : null}
        {model.effective_max_output_tokens > 0 ? (
          <DetailRow label={t('agent.composer.maxOutput')} value={model.effective_max_output_tokens.toLocaleString()} />
        ) : null}
        <DetailRow label={t('agent.composer.reasoningLevels')}
          value={model.supported_reasoning_levels.map(level => t(`settings.agent.reasoning.${level}`)).join(' / ')} />
        <div className={styles.capabilities}>
          <span data-enabled={model.supports_images ? 'true' : undefined}>
            <Image size={12} aria-hidden="true" />
            {t(model.supports_images ? 'agent.composer.imagesSupported' : 'agent.composer.imagesUnsupported')}
          </span>
          <span>{t(`agent.composer.modelSource.${model.source}`)}</span>
        </div>
      </> : null}
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <div className={styles['detail-row']}><span>{label}</span><strong>{value}</strong></div>
}
