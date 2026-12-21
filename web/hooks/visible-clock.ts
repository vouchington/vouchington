// The callback returns the delay to the next display change, or null at expiry.
export function watchVisibleClock(update: (now: number) => number | null) {
  let timer: ReturnType<typeof setTimeout> | undefined
  function tick() {
    clearTimeout(timer)
    if (document.hidden) return
    const delay = update(Date.now())
    if (delay === null) return
    // timer-allow: Refresh local time displays at the next visible change.
    timer = setTimeout(tick, delay)
  }
  document.addEventListener('visibilitychange', tick)
  tick()
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', tick)
  }
}
