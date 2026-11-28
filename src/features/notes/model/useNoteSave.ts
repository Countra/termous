import { App } from 'antd'
import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Note, NoteEditState, NoteGateway } from '#entities/note'
import { TermousApiError } from '#shared/api'
import { useNoteSaveShortcut } from './useNoteSaveShortcut'

export type NoteSaveInput = {
  title: RefObject<HTMLInputElement | null>
  checkBody: RefObject<(() => 'composing' | 'format' | undefined) | undefined>
  titleRequired: boolean
}

type RequestedExit = {
  proceed: () => void
  cancel?: (reason: 'cancelled' | 'save-failed') => void
  focused?: HTMLElement
}

export function useNoteSave({ api, edit, blocked = false, onSaving, onSaved }: {
  api: NoteGateway
  edit?: NoteEditState
  blocked?: boolean
  onSaving?: () => void
  onSaved: (note: Note) => void
}) {
  const { t } = useTranslation()
  const { message } = App.useApp()
  const inFlight = useRef(false)
  const restoreFocus = useRef<HTMLElement>(undefined)
  const title = useRef<HTMLInputElement>(null)
  const checkBody = useRef<NoteSaveInput['checkBody']['current']>(undefined)
  const [saving, setSaving] = useState(false)
  const [saveAsCopy, setSaveAsCopy] = useState(false)
  const [failure, setFailure] = useState<{ detail: string }>()
  const [titleRequired, setTitleRequired] = useState(false)
  const [exit, setExit] = useState<RequestedExit>()

  const reset = useCallback((copy = false) => {
    restoreFocus.current = undefined
    setSaveAsCopy(copy)
    setFailure(undefined)
    setTitleRequired(false)
    setExit(undefined)
  }, [])

  useLayoutEffect(() => {
    if (saving || !restoreFocus.current) return
    const element = restoreFocus.current
    restoreFocus.current = undefined
    const owner = element.ownerDocument
    // 请求结束时只恢复因控件禁用而丢失的焦点，避免抢走用户已切换的焦点。
    if (!blocked && element.isConnected && owner.activeElement === owner.body) element.focus({ preventScroll: true })
  }, [blocked, saving])

  const dirty = !!edit?.dirty
  const unchanged = !!edit?.original && !dirty && !saveAsCopy
  const input: NoteSaveInput = { title, checkBody, titleRequired: titleRequired && !edit?.draft.title.trim() }
  const feedback = failure ? { type: 'error' as const, title: t('notes.saveFailed'), description: failure.detail || undefined }
    : saveAsCopy ? { type: 'warning' as const, title: t('notes.conflict') } : undefined

  function requestExit(proceed: () => void, cancel?: RequestedExit['cancel']) {
    if (blocked || inFlight.current || exit) return false
    if (!dirty && !saveAsCopy) {
      proceed()
      return true
    }
    const focused = document.activeElement
    setExit({ proceed, cancel, focused: focused instanceof HTMLElement ? focused : undefined })
    return true
  }

  async function save(source: 'button' | 'shortcut' | 'exit', focused?: HTMLElement) {
    if (!edit || blocked || inFlight.current || (exit && source !== 'exit')) return
    const leave = source === 'exit' ? exit : undefined
    if (source === 'exit' && !leave) return
    if (leave) setExit(undefined)
    if (saveAsCopy && source === 'shortcut') {
      void message.warning(t('notes.conflict'))
      return
    }
    const body = checkBody.current?.()
    if (body === 'composing') {
      void message.info(t('notes.finishComposition'))
      leave?.cancel?.('save-failed')
      return
    }
    if (body === 'format') {
      void message.warning(t('notes.editor.formatError'))
      leave?.cancel?.('save-failed')
      return
    }
    if (!edit.draft.title.trim()) {
      setTitleRequired(true)
      title.current?.focus()
      leave?.cancel?.('save-failed')
      return
    }
    if (unchanged) {
      void message.info(t('notes.noChanges'))
      leave?.proceed()
      return
    }

    inFlight.current = true
    setSaving(true)
    setFailure(undefined)
    let saved: Note
    try {
      onSaving?.()
      saved = await api.save(edit.draft, saveAsCopy ? undefined : edit.original)
    } catch (reason) {
      restoreFocus.current = leave?.focused ?? focused
      if (edit.original && !saveAsCopy && reason instanceof TermousApiError && [404, 409, 410].includes(reason.status)) {
        setSaveAsCopy(true)
      } else {
        setFailure({ detail: reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '' })
      }
      leave?.cancel?.('save-failed')
      return
    } finally {
      inFlight.current = false
      setSaving(false)
    }
    reset()
    onSaved(saved)
    if (leave) leave.proceed()
    else restoreFocus.current = focused
    if (leave || saveAsCopy) void message.success(t(saveAsCopy ? 'notes.savedCopy' : 'notes.saved'))
  }

  const shortcutProps = useNoteSaveShortcut(Boolean(edit && !blocked && !exit), focused => void save('shortcut', focused))

  return {
    input, reset, inFlight, feedback, shortcutProps, requestExit,
    exitDialog: exit && {
      saveAsCopy,
      onSave: () => void save('exit'),
      onDiscard: () => {
        if (inFlight.current) return
        setExit(undefined)
        exit.proceed()
      },
      onCancel: () => {
        setExit(undefined)
        exit.cancel?.('cancelled')
      },
    },
    controls: {
      saving, saveAsCopy, dirty, unchanged,
      save: (event: MouseEvent<HTMLElement>) => {
        const focused = event.currentTarget.ownerDocument.activeElement
        void save('button', focused instanceof HTMLElement ? focused : undefined)
      },
    },
  }
}
