import { Folder, Folders, SquareTerminal } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { platformLabel, type Entry } from './catalog'
import view from './Preview.module.scss'

// 命令台和管理页都只展示摘要，预览不需要加载变量值。
export function EnvironmentDetails({ item, children }: { item: Entry; children?: ReactNode }) {
  const { t } = useTranslation()
  const template = 'bindings' in item || !!item.template_id
  const revision = 'bindings' in item ? item.revision : item.template_revision ?? item.revision
  return <>
    <div className={view.heading}>
      <div>
        <h3>{item.name}</h3>
        <div className={view.meta}>
          {template ? <Folders size={14} /> : <SquareTerminal size={14} />}
          {t(template ? 'commandEnvironmentManager.templateLabel' : 'commandEnvironmentManager.presetLabel')}
          <span>v{revision}</span>
        </div>
      </div>
      {children}
    </div>
    <dl className={view.summary}>
      <dt>{t('commandDispatch.environment.cwd')}</dt>
      <dd className={view.path}><Folder size={14} />{item.cwd || t('commandDispatch.environment.defaultShell')}</dd>
      <dt>Shell</dt>
      <dd>{item.shell || t('commandDispatch.environment.defaultShell')}</dd>
      {!!item.platforms?.length && <>
        <dt>{t('commandEnvironmentManager.platform')}</dt>
        <dd>{platformLabel(item.platforms, 'Linux / Windows')}</dd>
      </>}
      <dt>{t('commandDispatch.environment.variables')}</dt>
      <dd className={view.variables}>{item.variable_names?.length
        ? item.variable_names.map(name => <code key={name}>{name}</code>) : t('commandEnvironmentManager.none')}</dd>
    </dl>
  </>
}
