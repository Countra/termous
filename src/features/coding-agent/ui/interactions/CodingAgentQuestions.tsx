import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Input } from 'antd'
import { ArrowRight, Check, ChevronLeft, ChevronRight, ChevronUp, LoaderCircle, Pencil, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentInteraction } from '#common/coding-agent'
import styles from './CodingAgentQuestions.module.scss'
import rowStyles from '../CodingAgentDecisionRow.module.scss'

type Answers = Record<string, string[]>

export function CodingAgentQuestions({ value, disabled, answer, onError, deferredContent, inline }: {
  value: CodingAgentInteraction
  disabled: boolean
  answer: (fields: Answers) => Promise<void>
  onError: (error: string) => void
  deferredContent?: ReactNode
  inline?: boolean
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const reopen = useRef<HTMLButtonElement>(null)
  const focusRequested = useRef(false)
  const submitting = useRef(false)
  const [submission, setSubmission] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [collapsed, setCollapsed] = useState(false)
  const [position, setPosition] = useState(0)
  const [answers, setAnswers] = useState(() => new Map<string, string[]>())
  const [custom, setCustom] = useState(() => new Map<string, string>())
  const { questions } = value
  const question = questions[position]
  const choices = question.choices ?? []
  const title = question.description || question.title || t('codingAgent.waiting')
  const text = custom.get(question.id) ?? ''
  const last = position === questions.length - 1
  const willSubmit = questions.every(item => item.id === question.id || answers.has(item.id))
  const waiting = submission === 'sent' || value.state === 'submitted'
  const locked = disabled || waiting || submission === 'sending'

  useEffect(() => {
    if (focusRequested.current || document.activeElement === document.body) {
      const target = collapsed ? reopen.current : heading.current
      target?.focus({ preventScroll: true })
    }
    focusRequested.current = false
  }, [collapsed, position, waiting])

  function goToQuestion(index: number) {
    focusRequested.current = true
    setPosition(index)
  }

  async function commit(values: string[]) {
    if (locked || submitting.current) return
    const next = new Map(answers).set(question.id, values)
    setAnswers(next)
    if (!willSubmit) {
      // 可以乱序回答。空数组表示显式跳过，未回答的题目仍需用户处理。
      const following = questions.findIndex((item, index) => index > position && !next.has(item.id))
      goToQuestion(following >= 0 ? following : questions.findIndex(item => !next.has(item.id)))
      return
    }
    submitting.current = true
    setSubmission('sending')
    try {
      await answer(Object.fromEntries(next))
      setCustom(new Map())
      setAnswers(new Map())
      setSubmission('sent')
    } catch (error) {
      submitting.current = false
      setSubmission('idle')
      onError(error instanceof Error ? error.message : String(error))
    }
  }

  function submitCustomAnswer() {
    const response = text.trim()
    if (response) void commit([response])
  }

  function updateCustomAnswer(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const draft = event.target.value
    setCustom(current => new Map(current).set(question.id, draft))
  }

  function onCustomKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key !== 'Enter') return
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      if (question.is_secret) event.preventDefault()
      return
    }
    if (event.shiftKey && !question.is_secret) return
    event.preventDefault()
    if (!event.repeat) submitCustomAnswer()
  }

  const customInputProps = {
    className: rowStyles.input,
    'aria-label': t('codingAgent.customAnswer'),
    placeholder: t('codingAgent.customAnswerPlaceholder'),
    autoComplete: 'off',
    value: text,
    maxLength: 128 * 1024,
    disabled: locked,
    onChange: updateCustomAnswer,
    onKeyDown: onCustomKeyDown,
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (locked || event.nativeEvent.isComposing || event.keyCode === 229 || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (!(event.target instanceof HTMLElement) || event.target.closest('input, textarea, [contenteditable]')) return
    const choice = /^[1-9]$/.test(event.key) ? choices[Number(event.key) - 1] : undefined
    if (choice) {
      event.preventDefault()
      void commit([choice.value ?? choice.label])
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-question-option]')]
    if (!options.length) return
    const index = options.indexOf(event.target as HTMLButtonElement)
    if (index < 0 && event.target !== heading.current) return
    event.preventDefault()
    const next = index < 0 ? 0 : (index + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length
    options[next]?.focus()
  }

  return <>
    <div className={styles.dock} data-inline={inline || undefined}>
    {waiting ? <div className={`${styles.panel} ${styles.summary}`} role="status">
      <LoaderCircle aria-hidden="true" size={15} className={styles.spinner} />
      <span>{t('codingAgent.submitted')}</span>
    </div> : collapsed ? <button ref={reopen} type="button" className={`${styles.panel} ${styles.summary} ${styles.reopen}`} onClick={() => { focusRequested.current = true; setCollapsed(false) }}>
      <span>{t('codingAgent.reopenQuestion')}</span>
      <ChevronUp aria-hidden="true" size={16} />
    </button> : <section className={`${styles.panel} ${styles.questionnaire}`} aria-labelledby={titleId} aria-busy={submission === 'sending'} onKeyDown={onKeyDown}>
      <header className={styles.header}>
        <h3 id={titleId} key={question.id} ref={heading} tabIndex={-1}>{title}</h3>
        <div className={styles['header-actions']}>
          {questions.length > 1 && <div className={styles.pagination} role="group" aria-label={t('codingAgent.questionNavigation')}>
            <button type="button" className={styles.icon} disabled={locked || position === 0} aria-label={t('codingAgent.previousQuestion')}
              onClick={() => goToQuestion(position - 1)}><ChevronLeft aria-hidden="true" size={15} /></button>
            <span className={styles.progress} aria-live="polite">{position + 1} / {questions.length}</span>
            <button type="button" className={styles.icon} disabled={locked || last} aria-label={t('codingAgent.nextQuestion')}
              onClick={() => goToQuestion(position + 1)}><ChevronRight aria-hidden="true" size={15} /></button>
          </div>}
          <button type="button" className={styles.icon} disabled={locked} aria-label={t('codingAgent.deferQuestion')}
            onClick={() => { focusRequested.current = true; setCollapsed(true) }}><X aria-hidden="true" size={16} /></button>
        </div>
      </header>
      {choices.length > 0 && <div key={question.id} className={styles.body}>
        <ol className={styles.options}>
          {choices.map((choice, index) => {
            const selected = answers.get(question.id)?.[0] === (choice.value ?? choice.label)
            return <li key={index}>
              <button type="button" className={rowStyles.row + ' ' + styles.option} data-question-option data-selected={selected || undefined} aria-pressed={selected} disabled={locked}
                aria-keyshortcuts={index < 9 ? String(index + 1) : undefined} onClick={() => void commit([choice.value ?? choice.label])}>
                <span className={styles.number} aria-hidden="true">{index + 1}</span>
                <span className={styles.copy}>
                  <strong>{choice.label}</strong>
                  {choice.description && <small>{choice.description}</small>}
                </span>
                {selected ? <Check aria-hidden="true" className={styles.check} size={16} /> : <ArrowRight aria-hidden="true" className={styles.arrow} size={16} />}
              </button>
            </li>
          })}
        </ol>
      </div>}
      <form className={styles.footer} onSubmit={(event) => { event.preventDefault(); submitCustomAnswer() }}>
        <label className={rowStyles.row + ' ' + rowStyles.field}>
          <Pencil aria-hidden="true" size={15} />
          {question.is_secret
            ? <input key={question.id} type="password" {...customInputProps} />
            : <Input.TextArea key={question.id} variant="borderless" autoSize={{ minRows: 1 }} {...customInputProps} />}
        </label>
        <div className={styles['footer-action']}>
          {submission === 'sending' ? <LoaderCircle aria-hidden="true" size={16} className={styles.spinner} />
            : text.trim() ? <button type="submit" className={styles.primary} disabled={locked}>
              {t(willSubmit ? 'codingAgent.answer' : 'codingAgent.continueQuestion')}<ArrowRight aria-hidden="true" size={14} />
            </button>
              : <button type="button" className={styles.skip} disabled={locked} onClick={() => void commit([])}>{t('codingAgent.skipQuestion')}</button>}
        </div>
      </form>
    </section>}
    </div>
    {!value.blocking && (collapsed || waiting) && deferredContent}
  </>
}
