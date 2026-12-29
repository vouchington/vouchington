import { captureException } from '@sentry/nextjs'

type Ask = (destination: { key: string }) => void
type Traversal = { key: string; destination?: string }
const guards = new Set<Ask>()

// A traversal changes the current entry before popstate. Remember the exact
// entry we left, including when multiple entries have the same address.
let form: NavigationHistoryEntry | null = null
let pending: Traversal | null = null

function remember(event: NavigationCurrentEntryChangeEvent) {
  // A replaceState between traversal and popstate keeps the same key.
  // Don't adopt an intermediate entry while returning to the form.
  const current = window.navigation.currentEntry
  if (event.navigationType === 'push' || current?.key === form?.key) form = current
}

function traverse(request: Traversal) {
  pending = request
  const { committed, finished } = window.navigation.traverseTo(request.key)
  // Both promises can reject with the same error. A superseded traversal
  // may settle after the next one has already started.
  const reported = new Set<unknown>()
  function failed(error: unknown) {
    if (pending === request) pending = null
    if (error instanceof DOMException && error.name === 'AbortError') return
    if (reported.has(error)) return
    reported.add(error)
    captureException(error)
  }
  committed?.catch(failed)
  finished?.catch(failed)
}

export function interceptHistory(event: PopStateEvent) {
  if (!guards.size) return
  const target = window.navigation.currentEntry
  if (!form?.url || !target?.url) return
  if (target.key === pending?.key) {
    const { destination } = pending
    pending = null
    if (destination === undefined) return
    event.stopImmediatePropagation()
    guards.values().next().value?.({ key: destination })
    return
  }
  const origin = new URL(form.url)
  const next = new URL(target.url)
  if (!pending && origin.pathname === next.pathname && origin.search === next.search) {
    form = target
    return
  }

  // Keep both this traversal and the return trip out of the router so
  // the editor stays mounted throughout. The last requested entry wins.
  event.stopImmediatePropagation()
  traverse({ key: form.key, destination: target.key })
}

export function leaveForEntry(key: string) {
  traverse({ key })
}

// Cancel explicitly discards the edit. Only bypass the guard for the
// previous entry, so a no-op Back cannot exempt a later traversal.
export function discardChangesAndGoBack(back: () => void) {
  const current = guards.size ? window.navigation.currentEntry : null
  const previous = current && window.navigation.entries()[current.index - 1]
  if (previous) leaveForEntry(previous.key)
  else back()
}

export function guardHistory(ask: Ask) {
  const browser = window.navigation
  if (!browser) return
  guards.add(ask)
  if (guards.size === 1) {
    form = browser.currentEntry
    browser.addEventListener('currententrychange', remember)
  }
  return () => {
    guards.delete(ask)
    if (guards.size) return
    browser.removeEventListener('currententrychange', remember)
    form = null
    pending = null
  }
}
