'use client'

import { useEffect } from 'react'

/**
 * Gives the keyboard focus back to a control that was disabled while its request ran. The browser
 * moves the focus to the page when the focused control is disabled, and leaves it there.
 *
 * It does nothing after a click or tap, or when something else has the focus by then.
 */
export function BusyButtonFocus() {
  useEffect(() => {
    let last: HTMLElement | null = null
    let usesKeyboard = false

    function onFocusIn(event: FocusEvent) {
      last = event.target instanceof HTMLElement ? event.target : null
    }
    function onKeyDown(event: KeyboardEvent) {
      // A key pressed while nothing has the focus, such as Page Down, does not use the control.
      if (event.target !== document.body) usesKeyboard = true
    }
    function onPointerDown() {
      usesKeyboard = false
    }

    const observer = new MutationObserver(records => {
      if (!usesKeyboard || !last || last.matches(':disabled')) return
      if (document.activeElement !== document.body) return
      // The control itself changed, or the fieldset around it.
      if (records.some(record => record.target.contains(last))) last.focus({ preventScroll: true })
    })

    document.addEventListener('focusin', onFocusIn)
    // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- not a shortcut: notes that the keyboard was used last
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['disabled'],
      subtree: true,
    })
    return () => {
      observer.disconnect()
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [])

  return null
}
