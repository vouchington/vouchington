'use client'

import { useRef, type FocusEvent } from 'react'

export type Dismissal = {
  ask: (leave: () => void, field: HTMLElement | null) => void
}

// The form owns dirty state, even when the parent controls dismissal.
// Cancel and successful saves call the original change handler directly.
export function useGuardedDismissal(change: (open: boolean) => void) {
  const guard = useRef<Dismissal | null>(null)
  const field = useRef<HTMLElement | null>(null)

  function request(leave: () => void) {
    const active = guard.current
    if (!active) return leave()
    active.ask(leave, field.current)
  }

  function handleOpenChange(open: boolean) {
    if (open) change(true)
    else request(() => change(false))
  }

  function handleFocusCapture(event: FocusEvent) {
    const target = event.target
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)
      field.current = target
  }

  // Radix normally dismisses a non-modal popover and lets the pointer take
  // focus outside. Keep both the panel and its focus until the answer.
  function handleInteractOutside(event: CustomEvent<{ originalEvent: Event }>) {
    if (!guard.current) return
    event.preventDefault()
    event.detail.originalEvent.preventDefault()
    handleOpenChange(false)
  }

  // Appeals and disputes keep outside interactions blocked even when clean.
  // Radix Select options live in a portal outside the dialog.
  function handleSelectDialogOutside(event: CustomEvent<{ originalEvent: Event }>) {
    event.preventDefault()
    if (event.target instanceof Element && !event.target.closest('[role="listbox"]'))
      handleInteractOutside(event)
  }

  return {
    guard,
    request,
    handleOpenChange,
    handleFocusCapture,
    handleInteractOutside,
    handleSelectDialogOutside,
  }
}
