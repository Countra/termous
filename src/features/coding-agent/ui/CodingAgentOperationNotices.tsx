import { Button, Dropdown } from 'antd'
import { ListChecks } from 'lucide-react'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentOperation } from '#common/coding-agent'
import { contextActionMenuPopupClassName } from '#shared/ui'
import { codingAgentOperationTitle } from './codingAgentOperationTitle'
import { CodingAgentOperationNotice } from './CodingAgentOperationNotice'

export function CodingAgentOperationNotices({ operations, check, buttonClassName }: {
  operations: CodingAgentOperation[]
  check: (operation: CodingAgentOperation) => Promise<void>
  buttonClassName: string
}) {
  const { t } = useTranslation()
  const [selection, setSelection] = useState<{ newest: string; id: string; reopen: number }>()
  const [dismissed, setDismissed] = useState(() => new Map<string, { state: string; reopen: number }>())
  const newest = operations[operations.length - 1]
  // 有新回执时优先展示新回执，工具栏入口可以重新打开同一作用域内的任意回执。
  const current = selection?.newest === newest?.id ? selection : undefined
  const operation = operations.find(value => value.id === current?.id) ?? newest
  const id = operation?.id, state = operation?.state, reopen = current?.reopen ?? 0
  const closeNotice = useCallback(() => {
    if (!id || !state) return
    setDismissed(previous => {
      const next = new Map(previous)
      next.delete(id)
      next.set(id, { state, reopen })
      if (next.size > 40) next.delete(next.keys().next().value!)
      return next
    })
  }, [id, state, reopen])
  if (!newest || !operation) return null
  const closed = dismissed.get(operation.id)
  const visible = closed?.state !== operation.state || (reopen > 0 && closed.reopen !== reopen)
  const label = t('codingAgent.diagnostic.receipts')
  const items = operations.slice().reverse().map(value => ({ key: value.id, label: codingAgentOperationTitle(t, value) }))
  const noticeId = `receipt:${operation.id}:${operation.state}:${reopen}`

  return <>
    <Dropdown trigger={['click']} placement="bottomRight" classNames={{ root: contextActionMenuPopupClassName }}
      menu={{ items, onClick: ({ key }) => setSelection(previous => ({ newest: newest.id, id: key, reopen: (previous?.reopen ?? 0) + 1 })) }}>
      <Button type="text" className={buttonClassName} data-tour="coding-agent-receipts" icon={<ListChecks size={16} aria-hidden="true" />}
        aria-label={label} aria-haspopup="menu" title={label} />
    </Dropdown>
    {visible && <CodingAgentOperationNotice key={noticeId} id={noticeId} operation={operation} check={() => check(operation)} close={closeNotice} />}
  </>
}
