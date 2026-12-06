import { Button, Dropdown } from 'antd'
import { ListChecks } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentOperation } from '#common/coding-agent'
import { contextActionMenuPopupClassName } from '#shared/ui'
import { CodingAgentOperationNotice } from './CodingAgentOperationNotice'

export function CodingAgentOperationNotices({ operations, check, dismiss, buttonClassName }: {
  operations: CodingAgentOperation[]
  check: (operation: CodingAgentOperation) => Promise<void>
  dismiss: (operation: CodingAgentOperation) => void
  buttonClassName: string
}) {
  const { t } = useTranslation()
  const [selection, setSelection] = useState<{ newest: string; id: string; reopen: number }>()
  const newest = operations[operations.length - 1]
  if (!newest) return null
  // 有新回执时优先展示新回执，工具栏入口可以重新打开同一作用域内的任意回执。
  const current = selection?.newest === newest.id ? selection : undefined
  const operation = operations.find(value => value.id === current?.id) ?? newest
  const label = t('codingAgent.diagnostic.receipts')
  const items = operations.slice().reverse().map(value => {
    const action = t(`codingAgent.diagnostic.actions.${value.action}`, { defaultValue: t('codingAgent.diagnostic.action') })
    const status = value.state === 'completed' || value.state === 'failed' ? value.state : 'pending'
    return { key: value.id, label: t(`codingAgent.diagnostic.${status}`, { action }) }
  })

  return <>
    <Dropdown trigger={['click']} placement="bottomRight" classNames={{ root: contextActionMenuPopupClassName }}
      menu={{ items, onClick: ({ key }) => setSelection(previous => ({ newest: newest.id, id: key, reopen: (previous?.reopen ?? 0) + 1 })) }}>
      <Button type="text" className={buttonClassName} icon={<ListChecks size={16} aria-hidden="true" />}
        aria-label={label} aria-haspopup="menu" title={label} />
    </Dropdown>
    <CodingAgentOperationNotice key={operation.id} id={`receipt:${operation.id}:${current?.reopen ?? 0}`} operation={operation}
      check={() => check(operation)} dismiss={() => dismiss(operation)} />
  </>
}
