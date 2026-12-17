import { useLayoutEffect, useRef, useState } from 'react'
import type { CredentialView } from '#entities/credential'
import type { SSHAccessProfileDraft } from '#entities/ssh-access-profile'

export type RestoreSSHCredentialFocus = (focusSelector: boolean) => void

interface SSHCredentialCreationRequest {
  type: SSHAccessProfileDraft['auth_method']
  apply: (credential: CredentialView) => boolean
  restoreFocus: RestoreSSHCredentialFocus
}

export type RequestSSHCredentialCreation = (request: SSHCredentialCreationRequest) => void

export function useHostCredentialCreation(onBlockingChange: (blocked: boolean) => void) {
  const [dialog, setDialog] = useState<{ open: boolean; type: SSHCredentialCreationRequest['type'] } | null>(null)
  const requestRef = useRef<SSHCredentialCreationRequest | null>(null)
  const closeFocusRef = useRef<boolean | null>(null)

  useLayoutEffect(() => {
    const completed = requestRef.current
    if (dialog || !completed || closeFocusRef.current === null) return

    // 等工作区解除 inert 后再恢复焦点，避免焦点落到仍被屏蔽的控件上。
    const focusSelector = closeFocusRef.current
    requestRef.current = null
    closeFocusRef.current = null
    completed.restoreFocus(focusSelector)
    onBlockingChange(false)
  }, [dialog, onBlockingChange])

  const request: RequestSSHCredentialCreation = (next) => {
    if (requestRef.current) return
    requestRef.current = next
    closeFocusRef.current = null
    onBlockingChange(true)
    setDialog({ open: true, type: next.type })
  }

  const close = (focusSelector: boolean) => {
    if (!requestRef.current || closeFocusRef.current !== null) return
    closeFocusRef.current = focusSelector
    setDialog((current) => current ? { ...current, open: false } : current)
  }

  return {
    dialog,
    requestRef,
    request,
    close,
    applySaved(credential: CredentialView) {
      const current = requestRef.current
      if (!current || closeFocusRef.current !== null) return
      close(credential.type === current.type && current.apply(credential))
    },
    finishClose() {
      if (requestRef.current && closeFocusRef.current !== null) setDialog(null)
    },
  }
}
