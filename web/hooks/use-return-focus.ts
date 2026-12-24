import { useRef, type FocusEvent } from 'react'

type AutoFocusHandler = (event: Event) => void

interface ReturnFocusProps {
  onOpenAutoFocus?: AutoFocusHandler
  onCloseAutoFocus?: AutoFocusHandler
  onFocusCapture?: (event: FocusEvent<HTMLDivElement>) => void
}

/**
 * Returns the focus to the element that had it when a dialog opened. Radix does this only for a
 * dialog with a trigger; one opened by code would leave the focus on the page. An element that is
 * gone by then, such as a menu item, is left to Radix.
 *
 * A dialog can focus its own field in an effect, before Radix looks for one, and Radix then skips
 * `onOpenAutoFocus`. The first focus that enters the dialog still names the element it left.
 */
export function useReturnFocus({
  onOpenAutoFocus,
  onCloseAutoFocus,
  onFocusCapture,
}: ReturnFocusProps) {
  // Undefined until the dialog takes the focus, and null when nothing had it before.
  const opener = useRef<HTMLElement | null | undefined>(undefined)

  function remember(element: EventTarget | null) {
    if (opener.current !== undefined) return
    opener.current = element instanceof HTMLElement && element !== document.body ? element : null
  }

  return {
    onFocusCapture(event: FocusEvent<HTMLDivElement>) {
      remember(event.relatedTarget)
      onFocusCapture?.(event)
    },
    onOpenAutoFocus(event: Event) {
      remember(document.activeElement)
      onOpenAutoFocus?.(event)
    },
    onCloseAutoFocus(event: Event) {
      const element = opener.current
      opener.current = undefined
      onCloseAutoFocus?.(event)
      if (event.defaultPrevented || !element?.isConnected) return
      event.preventDefault()
      element.focus({ preventScroll: true })
    },
  }
}
