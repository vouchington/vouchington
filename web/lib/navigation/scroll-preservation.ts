interface PreservedScrollPosition {
  pathname: string
  scrollY: number
}

let preservedScrollPosition: PreservedScrollPosition | null = null

interface ScrollPreservingClickEvent {
  defaultPrevented: boolean
  button: number
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

/** A click that should navigate in place, not open a new tab or window. */
export function isPlainPrimaryClick(event: ScrollPreservingClickEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  )
}

function preserveScrollForPathname(pathname: string, scrollY = window.scrollY) {
  preservedScrollPosition = { pathname, scrollY }
}

export function consumePreservedScrollPosition(pathname: string): number | null {
  if (preservedScrollPosition === null) return null

  const scrollY =
    preservedScrollPosition.pathname === pathname ? preservedScrollPosition.scrollY : null
  preservedScrollPosition = null
  return scrollY
}

export function preserveScrollForInternalHrefClick(
  event: ScrollPreservingClickEvent,
  href: unknown,
): boolean {
  if (!isPlainPrimaryClick(event) || typeof href !== 'string') return false

  try {
    const url = new URL(href, window.location.href)
    if (url.origin !== window.location.origin) return false
    preserveScrollForPathname(url.pathname)
    return true
  } catch {
    // Ignore malformed hrefs; normal navigation handling can decide what to do.
    return false
  }
}
