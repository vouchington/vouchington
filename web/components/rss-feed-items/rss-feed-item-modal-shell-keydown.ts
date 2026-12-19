// Selector for the Radix ScrollArea Viewport element that wraps article content.
const SCROLL_VP_SEL = '[data-radix-scroll-area-viewport]'
// Selector for ARIA widget containers that use ArrowUp/Down for their own navigation
// (e.g. Radix DropdownMenu, Select). Events from inside these must not be redirected
// to item navigation — the widget consumes them first.
const MENU_SEL = '[role="menu"],[role="listbox"]'
// Selector for secondary/nested dialogs (e.g. "Send to followers"). Events from inside
// a dialog that is NOT the RSS item modal itself must not navigate items.
const DIALOG_SEL = '[role="dialog"],[role="alertdialog"]'
// data-pw attribute set on the RSS item modal's DialogContent — used to distinguish it
// from secondary portaled dialogs when checking the nearest ancestor dialog.
const RSS_MODAL_SEL = '[data-pw="rss-feed-item-modal"]'

// Pixels scrolled per ArrowUp/Down when focus is outside the viewport.
const SCROLL_STEP = 48

interface ScrollNavCallbacks {
  navigatePrevious: () => boolean
  navigateNext: () => boolean
}

/**
 * Creates a `window` keydown handler for arrow-key navigation in the news feed item modal.
 *
 * ArrowLeft/Up → previous item; ArrowRight/Down → next item.
 * When focus is inside the scroll viewport (the dialog focuses it on open), ArrowUp/Down
 * scroll the article natively until it can scroll no further in that direction; at the top
 * ArrowUp navigates to the previous item, at the bottom ArrowDown to the next. A short article
 * that does not scroll navigates immediately.
 * When focus is on a footer button instead, the same edge rule applies and the handler scrolls
 * the viewport itself.
 * Left/Right always navigate regardless of focus location.
 *
 * Optional chaining on `closest` is intentional: `event.target` may be the `Window`
 * object (not an Element) when the event is dispatched directly on `window` in unit tests.
 */
export function createScrollNavKeyHandler({
  navigatePrevious,
  navigateNext,
}: ScrollNavCallbacks): (event: KeyboardEvent) => void {
  return (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable ||
      event.isComposing
    )
      return
    const upDown = event.key === 'ArrowUp' || event.key === 'ArrowDown'
    // If another handler (e.g. Radix DropdownMenu trigger opening its popup) already called
    // preventDefault(), don't also navigate the feed.
    if (upDown && event.defaultPrevented) return
    const el = target as unknown as Element | null
    const nearestDialog = el?.closest?.(DIALOG_SEL)
    if (
      upDown &&
      (el?.closest?.(MENU_SEL) || (nearestDialog && !nearestDialog.matches(RSS_MODAL_SEL)))
    )
      return
    // Focus is usually in the viewport, but after navigating it returns to the footer buttons;
    // resolve the modal's viewport from either so a long article scrolls before it navigates.
    const focusViewport = upDown ? el?.closest?.(SCROLL_VP_SEL) : null
    const viewport =
      focusViewport ??
      (upDown ? el?.closest?.(RSS_MODAL_SEL)?.querySelector<HTMLElement>(SCROLL_VP_SEL) : null)
    if (viewport) {
      const atTop = viewport.scrollTop <= 0
      const atBottom = viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 1
      if (event.key === 'ArrowUp' ? !atTop : !atBottom) {
        // Native scrolling only applies when focus is inside the viewport; scroll it ourselves
        // when focus sits on a footer button.
        if (!focusViewport) {
          viewport.scrollBy({ top: event.key === 'ArrowUp' ? -SCROLL_STEP : SCROLL_STEP })
          event.preventDefault()
        }
        return
      }
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      if (navigatePrevious()) event.preventDefault()
    } else if ((event.key === 'ArrowRight' || event.key === 'ArrowDown') && navigateNext())
      event.preventDefault()
  }
}
