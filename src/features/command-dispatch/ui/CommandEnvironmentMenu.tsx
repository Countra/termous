import { Input } from 'antd'
import { Boxes, Check, ChevronRight, FolderCog, Folders, Link2, MonitorDot, Search, Settings2, SquareTerminal } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandExecutionMode } from '#common/contracts'
import type { CommandContextInput, CommandEnvironmentPreset, CommandExecutionContext } from '#entities/command-dispatch'
import type { Session } from '#entities/session'
import { TermousApiError } from '#shared/api'
import { supportsMode, type DispatchMode } from '../model/commandEnvironment'
import type { CommandPresets } from '../model/useCommandPresets'
import { CommandTemplateOptions, type TemplateActions } from './CommandTemplateOptions'
import { useCommandPopoverSpace } from './useCommandPopoverSpace'
import styles from './CommandEnvironmentMenu.module.scss'

interface MenuProps extends TemplateActions {
  trigger: RefObject<HTMLButtonElement | null>
  mode: DispatchMode
  defaultMode?: CommandExecutionMode
  targets: Session[]
  current?: CommandExecutionContext
  presets: CommandPresets
  busy: boolean
  setBusy: (value: boolean) => void
  apply: (input: Omit<CommandContextInput, 'session_id'>) => Promise<void>
  onClose: () => void
  onSelect: (mode: 'auto' | CommandExecutionMode) => void
  onConfigure: (view: 'custom' | 'manage') => void
}

const modeIcons = { auto: MonitorDot, interactive: SquareTerminal, isolated: Boxes, configured: FolderCog }

export function CommandModeIcon({ mode }: { mode: DispatchMode }) {
  const Icon = modeIcons[mode]
  return <Icon size={15} aria-hidden="true" />
}

export function CommandEnvironmentMenu({ trigger, mode, defaultMode, targets, current, presets, busy, setBusy, apply, onClose, onSelect, onConfigure, profileLabel, applyBatch }: MenuProps) {
  const { t } = useTranslation()
  const [failure, setFailure] = useState('')
  const space = useCommandPopoverSpace(trigger, true)
  const [linking, setLinking] = useState(false)
  const request = useRef<{ id: string; revision: number; key: string } | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const single = targets.length === 1 && targets[0]
  const quick = single && single.ssh_profile_id && supportsMode(single, 'configured')
  const multi = targets.length > 1 && targets.every(item => item.ssh_profile_id && supportsMode(item, 'configured'))
  useLayoutEffect(() => {
    if (trigger.current?.matches(':focus-visible')) {
      const active = panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:enabled')
      const first = panel.current?.querySelector<HTMLButtonElement>('button:enabled')
      const focusTarget = active ?? first
      focusTarget?.focus({ preventScroll: true })
    }
  }, [trigger])

  async function choose(preset: CommandEnvironmentPreset) {
    if (busy) return
    setBusy(true)
    setFailure('')
    try {
      if (request.current?.id !== preset.id || request.current.revision !== preset.revision) {
        request.current = { id: preset.id, revision: preset.revision, key: crypto.randomUUID() }
      }
      await apply({ client_request_id: request.current.key, preset_id: preset.id, expected_revision: preset.revision })
    } catch (error) {
      if (error instanceof TermousApiError && [404, 409].includes(error.status)) {
        setFailure('changed')
        presets.retry()
      } else setFailure('switchFailed')
    } finally { setBusy(false) }
  }

  return <div ref={panel} className={styles.menu} role="group" aria-label={t('commandDispatch.environment.mode')}
    data-compact={!linking && space < 400 && (!!quick || multi)} style={{ maxHeight: Math.min(space, 518) }}
    aria-busy={busy} onKeyDown={event => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.preventDefault()
        if (!busy) onClose()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, input:enabled')]
        const index = items.indexOf(document.activeElement as HTMLElement)
        if (index < 0) return
        event.preventDefault()
        items[(index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length]?.focus()
      }
    }}>
    {!linking && <div className={styles.heading}>{t('commandDispatch.environment.mode')}</div>}
    {!linking && (Object.keys(modeIcons) as DispatchMode[]).map(value => {
      const available = targets.every(item => supportsMode(item, value))
      const selected = mode === value && (value !== 'configured' || !current?.preset_id)
      const hint = !available ? t('commandDispatch.environment.unavailable')
        : value === 'auto' && defaultMode ? t(`commandDispatch.environment.defaultMode.${defaultMode}`)
        : t(`commandDispatch.environment.hint.${value}`)
      return <button key={value} type="button" disabled={busy || !available} className={styles.option}
        title={hint} aria-pressed={selected} onClick={() => value === 'configured' ? onConfigure('custom') : onSelect(value)}>
        <i className={styles.symbol}><CommandModeIcon mode={value} /></i>
        <span><strong>{t(`commandDispatch.environment.${value}`)}</strong>
          <small>{hint}</small>
        </span>
        {value === 'configured' ? <ChevronRight size={15} /> : selected && <Check size={15} />}
      </button>
    })}
    {quick && !linking && <>
      <div className={styles.heading}>
        {t('commandDispatch.environment.presets')}
        <button type="button" disabled={busy || presets.loading} onClick={() => onConfigure('manage')}>
          <Settings2 size={14} aria-hidden="true" />{t('commandDispatch.environment.manage')}
        </button>
      </div>
      <CommandPresetList presets={presets} disabled={busy} onSelect={item => void choose(item)} runtime={single.ssh_runtime}
        selected={current?.preset_id} revision={current?.revision} />
      <button type="button" className={styles.link} disabled={busy} onClick={() => { setFailure(''); setLinking(true) }}>
        <Link2 size={14} />{t('commandDispatch.environment.linkTemplate')}
      </button>
    </>}
    {(multi || linking) && <CommandTemplateOptions targets={targets} profileLabel={profileLabel} applyBatch={applyBatch}
      busy={busy} setBusy={setBusy} onManage={() => onConfigure('manage')} onBack={() => { presets.retry(); setLinking(false) }} />}
    {failure && <div role="alert" className={styles.error}>{t(`commandDispatch.environment.${failure}`)}</div>}
  </div>
}

interface ListProps {
  runtime: Session['ssh_runtime']
  presets: CommandPresets
  selected?: string
  revision?: number
  disabled: boolean
  onSelect: (item: CommandEnvironmentPreset) => void
}

export function CommandPresetList({ presets, selected, revision, disabled, onSelect, runtime }: ListProps) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const filter = query.trim().toLowerCase()
  const items = presets.items.filter(item => !filter || [item.name, item.cwd, item.shell].some(text => text?.toLowerCase().includes(filter)))
  if (presets.loading) return <div className={styles.notice} role="status">{t('commandDispatch.environment.loading')}</div>
  if (presets.failed) return <div role="alert" className={styles.notice}>
    {t('commandDispatch.environment.loadFailed')} <button type="button" onClick={presets.retry}>{t('app.retry')}</button>
  </div>
  return <>
    {(presets.items.length > 5 || query) && <Input allowClear size="small" prefix={<Search size={13} />}
      aria-label={t('commandDispatch.environment.search')} placeholder={t('commandDispatch.environment.search')}
      value={query} onChange={event => setQuery(event.target.value)} />}
    <div className={styles.list}>
      {!items.length && <div className={styles.notice}>{t(filter ? 'commandDispatch.environment.noMatch' : 'commandDispatch.environment.empty')}</div>}
      {items.map(item => {
        const active = item.id === selected && (revision === undefined || item.revision === revision)
        const blocked = item.route_changed ? 'routeChanged'
          : runtime?.platform && item.platforms && !item.platforms.some(p => p === runtime.platform) ? 'incompatible'
          : item.shell && !runtime?.tools?.shells?.includes(item.shell) ? 'invalidShell' : ''
        const source = t(item.template_id ? 'commandDispatch.environment.global' : 'commandDispatch.environment.personal')
        const origin = item.ownership && item.ownership.source !== 'user' && t(`commandEnvironmentManager.sources.${item.ownership.source}`)
        const detail = blocked ? t(`commandDispatch.environment.${blocked}`) : [origin, item.cwd || item.shell || source].filter(Boolean).join(' · ')
        const Icon = item.template_id ? Folders : SquareTerminal
        const description = [source, item.shell, item.cwd, blocked && detail].filter(Boolean).join(' · ')
        return <button key={item.id} type="button" className={styles.option} disabled={disabled || !!blocked}
          title={item.name + ' · v' + (item.template_revision ?? item.revision) + '\n' + description}
          aria-description={source} aria-pressed={active} onClick={() => onSelect(item)}>
          <Icon size={16} aria-hidden="true" />
          <span><strong>{item.name}</strong><small dir="auto">{detail}</small></span>
          {active ? <Check size={15} /> : item.id === presets.recent && <em>{t('commandDispatch.environment.recent')}</em>}
        </button>
      })}
    </div>
  </>
}
