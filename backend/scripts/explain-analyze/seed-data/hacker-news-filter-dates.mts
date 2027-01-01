// Production's `1m` and hot windows both look back exactly 30 days.
const RECENT_WINDOW_MS = 30 * 24 * 60 * 60_000

/**
 * Recent posts sit at the end of the previous month. A 30-day window opening from an anchor on
 * the 31st starts after them, so the decision instant is held to the last one that reaches them.
 *
 * RSS items sit on the anchor day instead. Their feed walks newest first through at most seven days,
 * so a date fixed to the month would age out of it, and until then sink below more seeded items
 * each day. Their scenarios decide at the anchor, the default.
 */
export function hackerNewsFilterDates(now: Date, dayAnchorMs: number) {
  const recent = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 12))
  return {
    recent,
    rssPublishedAt: new Date(dayAnchorMs),
    decisionInstant: new Date(Math.min(dayAnchorMs, recent.getTime() + RECENT_WINDOW_MS)),
  }
}
