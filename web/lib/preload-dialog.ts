type DialogImport = () => Promise<unknown>

/**
 * Start a dialog's chunk download. The import function is the one the lazy component uses, so a
 * repeat call reuses the module cache. A failure is swallowed here: opening the dialog runs the
 * same import and shows the error boundary.
 */
export function preloadDialog(importDialog: DialogImport): void {
  importDialog().catch(ignorePreloadFailure)
}

function ignorePreloadFailure(): void {}

/** Preload each dialog once the page has loaded and the browser is idle. Returns a canceller. */
export function preloadDialogsWhenIdle(importDialogs: readonly DialogImport[]): () => void {
  let cancelled = false
  let cancelIdle: (() => void) | undefined

  const schedule = () => {
    const run = () => {
      if (cancelled) return
      for (const importDialog of importDialogs) preloadDialog(importDialog)
    }
    if (typeof window.requestIdleCallback === 'function') {
      const { cancelIdleCallback } = window
      const handle = window.requestIdleCallback(run)
      cancelIdle = () => cancelIdleCallback(handle)
    } else {
      // timer-allow: Defer dialog preload when idle callbacks are unavailable.
      const handle = window.setTimeout(run, 1)
      cancelIdle = () => window.clearTimeout(handle)
    }
  }

  if (document.readyState === 'complete') {
    schedule()
    return () => {
      cancelled = true
      cancelIdle?.()
    }
  }
  window.addEventListener('load', schedule, { once: true })
  return () => {
    cancelled = true
    window.removeEventListener('load', schedule)
    cancelIdle?.()
  }
}

/** Handlers that preload a dialog when the user shows intent to open its trigger. */
export function dialogPreloadHandlers(importDialog: DialogImport) {
  const preload = () => preloadDialog(importDialog)
  return { onFocus: preload, onPointerDown: preload, onPointerEnter: preload }
}
