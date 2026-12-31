const SCROLL_INTENT_MS = 800

/** Only continuous downward movement can extend an existing touch gesture. */
export function createInlineScrollIntent() {
  let last = Number.NEGATIVE_INFINITY
  let touchY: number | undefined
  function reset() {
    last = Number.NEGATIVE_INFINITY
    touchY = undefined
  }
  function recent(time: number) {
    return time >= last && time - last <= SCROLL_INTENT_MS
  }
  function start(event: Pick<Event, 'isTrusted' | 'timeStamp'>, y?: number) {
    if (!event.isTrusted) return
    last = event.timeStamp
    touchY = y
  }
  function scroll(event: Pick<Event, 'isTrusted' | 'timeStamp'>, y: number, height: number) {
    if (touchY === undefined || !event.isTrusted) return
    const delta = y - touchY
    if (!recent(event.timeStamp) || delta < 0 || delta > height) reset()
    else if (delta > 0) start(event, y)
  }
  function finish() {
    // IntersectionObserver can deliver the last crossing after scrollend.
    touchY = undefined
  }
  return { reset, recent, start, scroll, finish }
}
