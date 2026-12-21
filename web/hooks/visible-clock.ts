import { waitForDelay } from '@/lib/wait-for-delay'

// The callback returns the delay to the next display change, or null at expiry.
export function watchVisibleClock(update: (now: number) => number | null) {
  let visible: AbortController | undefined

  async function run(signal: AbortSignal) {
    while (!signal.aborted && !document.hidden) {
      const delay = update(Date.now())
      if (delay === null) return
      // oxlint-disable-next-line no-await-in-loop -- Each tick computes the delay to the next display change.
      await waitForDelay(delay, signal)
    }
  }

  function visibilityChanged() {
    visible?.abort()
    if (document.hidden) return
    visible = new AbortController()
    void run(visible.signal)
  }
  document.addEventListener('visibilitychange', visibilityChanged)
  visibilityChanged()
  return () => {
    visible?.abort()
    document.removeEventListener('visibilitychange', visibilityChanged)
  }
}
