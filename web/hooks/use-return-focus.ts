import { useRef } from 'react'

type AutoFocusHandler = (event: Event) => void

interface AutoFocusProps {
  onOpenAutoFocus?: AutoFocusHandler
  onCloseAutoFocus?: AutoFocusHandler
}

/**
 * Returns the focus to the element that had it when a dialog opened. Radix does this only for a
 * dialog with a trigger; one opened by code would leave the focus on the page. An element that is
 * gone by then, such as a menu item, is left to Radix.
 *
 * Radix does not call `onOpenAutoFocus` when a field in the dialog has `autoFocus`, so such a
 * dialog cannot return the focus. Radix already focuses the first field.
 */
export function useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus }: AutoFocusProps) {
  const opener = useRef<HTMLElement | null>(null)

  return {
    onOpenAutoFocus(event: Event) {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null
      onOpenAutoFocus?.(event)
    },
    onCloseAutoFocus(event: Event) {
      const element = opener.current
      opener.current = null
      onCloseAutoFocus?.(event)
      if (event.defaultPrevented || !element?.isConnected) return
      event.preventDefault()
      element.focus({ preventScroll: true })
    },
  }
}
