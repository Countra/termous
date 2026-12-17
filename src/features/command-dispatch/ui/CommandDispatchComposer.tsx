import { App as AntdApp, Tooltip } from 'antd'
import { ChevronRight, CornerDownLeft, FolderOpen, SquareTerminal, TriangleAlert } from 'lucide-react'
import { useId, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { describeCommandEnvironment } from '#common/contracts'
import type { CommandExecutionContext } from '#entities/command-dispatch'
import { uiStyles } from '#shared/ui'
import { containsCommandLineBreak } from '../model/commandDispatchSelection'
import styles from './CommandDispatchComposer.module.scss'

interface CommandDispatchComposerProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  inputRef: RefObject<HTMLTextAreaElement | null>
  canSend: boolean
  busy: boolean
  invalid: boolean
  validationMessage: string
  targetCount: number
  environmentPicker: ReactNode
  context?: CommandExecutionContext
}

const tooltipClassNames = { root: `${uiStyles.tooltip} termous-tooltip` }

export function CommandDispatchComposer({
  value,
  onChange,
  onSubmit,
  inputRef,
  canSend,
  busy,
  invalid,
  validationMessage,
  targetCount,
  environmentPicker,
  context,
}: CommandDispatchComposerProps) {
  const { t } = useTranslation()
  const { message } = AntdApp.useApp()
  const validationId = useId()
  return (
    <section className={styles.root} aria-label={t('commandDispatch.editor')}>
      <label className={styles.editor} data-invalid={invalid || undefined}>
        <ChevronRight className={styles.prompt} size={16} aria-hidden="true" />
        <textarea
          ref={inputRef}
          value={value}
          rows={2}
          wrap="soft"
          maxLength={8192}
          autoComplete="off"
          spellCheck={false}
          aria-label={t('commandDispatch.commandInput')}
          aria-invalid={invalid || undefined}
          aria-describedby={validationMessage ? validationId : undefined}
          placeholder={t('commandDispatch.commandPlaceholder')}
          data-command-dispatch-input=""
          onChange={(event) => {
            // 软换行只影响显示；拖放或输入法插入的真实换行仍需拒绝。
            if (containsCommandLineBreak(event.target.value)) {
              void message.warning(t('commandDispatch.multilineRejected'))
              return
            }
            onChange(event.target.value)
          }}
          onPaste={(event) => {
            if (!containsCommandLineBreak(event.clipboardData.getData('text/plain'))) return
            event.preventDefault()
            void message.warning(t('commandDispatch.multilineRejected'))
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            // 长按回车产生的重复按键不能创建新的命令任务。
            if (!event.repeat && canSend) onSubmit()
          }}
        />
      </label>
      {validationMessage ? (
        <Tooltip title={validationMessage} classNames={tooltipClassNames} trigger={['hover', 'focus']}>
          <span id={validationId} className={styles.validation} role="alert" tabIndex={0}>
            <TriangleAlert size={15} aria-hidden="true" />
            <span>{validationMessage}</span>
          </span>
        </Tooltip>
      ) : context ? (
        <Tooltip title={describeCommandEnvironment(context, t('commandDispatch.environment.temporary'))}
          trigger={['hover', 'focus']} classNames={tooltipClassNames}>
          <span className={styles.location} tabIndex={0}>
            {context.cwd ? <FolderOpen size={14} /> : <SquareTerminal size={14} />}
            <span dir="auto">{context.cwd || context.shell || t('commandDispatch.environment.defaultShell')}</span>
          </span>
        </Tooltip>
      ) : null}
      <footer className={styles.footer}>
        {environmentPicker}
        <button
          type="button"
          className={styles.send}
          disabled={!canSend}
          aria-label={busy ? t('commandDispatch.sending') : t('commandDispatch.sendToCount', { count: targetCount })}
          aria-busy={busy || undefined}
          aria-keyshortcuts="Enter"
          title={t('commandDispatch.enterToSend')}
          data-command-dispatch-send=""
          onClick={onSubmit}
        >
          <span>{busy ? t('commandDispatch.sending') : t('commandDispatch.execute')}</span>
          {targetCount > 1 ? <small className={styles['send-count']} aria-hidden="true">{targetCount}</small>
            : <kbd aria-hidden="true"><CornerDownLeft size={12} /></kbd>}
        </button>
      </footer>
    </section>
  )
}
