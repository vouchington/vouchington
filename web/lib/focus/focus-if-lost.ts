/** A ref callback for an element that replaces the button the person has just used. Never scrolls. */
export function focusIfLost(element: HTMLElement | null) {
  if (element && document.activeElement === document.body) element.focus({ preventScroll: true })
}
