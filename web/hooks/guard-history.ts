type Ask = (destination: { key: string }) => void
const guards = new Set<Ask>()

// A traversal changes the current entry before popstate. Remember the exact
// entry we left, including when multiple entries have the same address.
let from: NavigationHistoryEntry | null = null
let restoring: { key: string; destination: string } | null = null
let leaving: string | null = null

function remember(event: NavigationCurrentEntryChangeEvent) {
  // A replaceState between traversal and popstate keeps the same key.
  if (event.navigationType === 'traverse') from = event.from
}

export function interceptHistory(event: PopStateEvent) {
  if (!guards.size) return
  const origin = from
  from = null
  const target = window.navigation.currentEntry
  if (!origin?.url || !target?.url) return
  if (target.key === leaving) {
    leaving = null
    return
  }
  if (target.key === restoring?.key) {
    const key = restoring.destination
    restoring = null
    event.stopImmediatePropagation()
    guards.values().next().value?.({ key })
    return
  }
  if (new URL(origin.url).pathname === new URL(target.url).pathname) return

  // Keep both this traversal and the return
  // trip out of the router so the editor stays mounted throughout.
  event.stopImmediatePropagation()
  restoring = { key: origin.key, destination: target.key }
  window.navigation.traverseTo(origin.key)
}

export function leaveForEntry(key: string) {
  leaving = key
  window.navigation.traverseTo(key)
}

export function guardHistory(ask: Ask) {
  const browser = window.navigation
  if (!browser) return
  guards.add(ask)
  if (guards.size === 1) {
    browser.addEventListener('currententrychange', remember)
  }
  return () => {
    guards.delete(ask)
    if (guards.size) return
    browser.removeEventListener('currententrychange', remember)
    from = null
    restoring = null
    leaving = null
  }
}
