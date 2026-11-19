import { Button, Dropdown } from 'antd'
import { MoreHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { contextActionMenuPopupClassName } from '#shared/ui'
import type { CodingAgentAction } from '#common/coding-agent'

type SessionAction = Extract<CodingAgentAction, 'resume' | 'rename' | 'fork' | 'unarchive' | 'archive' | 'delete'> | 'settings' | 'properties'

export function CodingAgentSessionMenu({ archived, onAction }: { archived: boolean; onAction: (action: SessionAction) => void }) {
  const { t } = useTranslation()
  const keys: readonly SessionAction[] = ['resume', 'settings', 'rename', 'properties', 'fork', archived ? 'unarchive' : 'archive', 'delete']
  const items = keys.map(key => ({
    key,
    label: t(key === 'settings' ? 'codingAgent.sessionSettings' : `codingAgent.${key}`),
    danger: key === 'delete',
  }))
  return <Dropdown trigger={['click']} classNames={{ root: contextActionMenuPopupClassName }}
    menu={{ items, onClick: ({ key }) => { const action = keys.find(value => value === key); if (action) onAction(action) } }}>
    <Button type="text" aria-label={t('codingAgent.sessionActions')} aria-haspopup="menu" icon={<MoreHorizontal size={18} />} />
  </Dropdown>
}
