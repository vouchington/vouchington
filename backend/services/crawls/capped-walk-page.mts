export type CappedWalkPageResult<Row extends { eligible: boolean }> = {
  dispatched: Row[]
  lastConsumed: Row | undefined
  rawRowsRead: number
  laneHasMore: boolean
}

/**
 * Consumes a single-statement capped walk page up to `batchLimit` eligible rows.
 * Sets `lastConsumed` to the last row dispatched or skipped as ineligible (not the last row
 * read from SQL), so rows read past `batchLimit` are never skipped on continuation.
 * `rawRowsRead` counts every visible row returned from the capped walk.
 */
export function consumeCappedWalkPage<Row extends { eligible: boolean }>(
  rows: readonly Row[],
  batchLimit: number,
  rawLimit: number,
): CappedWalkPageResult<Row> {
  const visible = rows.length > rawLimit ? rows.slice(0, rawLimit) : rows
  const dispatched: Row[] = []
  let lastConsumed: Row | undefined
  let consumedCount = 0

  for (const row of visible) {
    if (row.eligible && dispatched.length >= batchLimit) break
    consumedCount += 1
    lastConsumed = row
    if (row.eligible) dispatched.push(row)
    if (dispatched.length >= batchLimit) break
  }

  const laneHasMore = consumedCount < visible.length || rows.length > rawLimit
  return {
    dispatched,
    lastConsumed,
    rawRowsRead: visible.length,
    laneHasMore,
  }
}
