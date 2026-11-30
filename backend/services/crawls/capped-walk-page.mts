type EligibleRow<Row extends { eligible: boolean }> = [Extract<Row, { eligible: true }>] extends [
  never,
]
  ? Row
  : Extract<Row, { eligible: true }>

export type CappedWalkPageResult<Row extends { eligible: boolean }> = {
  dispatched: Array<EligibleRow<Row>>
  lastConsumed: Row | undefined
  rawRowsRead: number
  laneHasMore: boolean
}

function isEligibleRow<Row extends { eligible: boolean }>(row: Row): row is EligibleRow<Row> {
  return row.eligible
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
  const dispatched: Array<EligibleRow<Row>> = []
  let lastConsumed: Row | undefined
  let consumedCount = 0

  for (const row of visible) {
    consumedCount += 1
    lastConsumed = row
    if (isEligibleRow(row)) dispatched.push(row)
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
