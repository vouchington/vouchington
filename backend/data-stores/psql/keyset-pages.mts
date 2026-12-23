export type KeysetPagesOptions<Row> = {
  batchSize: number
  /** The most rows one run hands to `handler`. */
  maxRows: number
  /** Read at most `limit` rows that sort after `after`, or the first rows when it is undefined. */
  readPage: (after: Row | undefined, limit: number) => Promise<Row[]>
  handler: (rows: Row[]) => Promise<void>
}

export type KeysetPagesResult<Row> = { hasMore: boolean; lastRow?: Row }

/**
 * Walk a keyset in batches, finishing each page's query before its handler runs, so the handler
 * can call other services without holding a connection. `readPage` must order by a unique key.
 */
export async function executeHandlerWithKeysetPages<Row>({
  batchSize,
  maxRows,
  readPage,
  handler,
}: KeysetPagesOptions<Row>): Promise<KeysetPagesResult<Row>> {
  let remaining = maxRows
  let lastRow: Row | undefined
  for (;;) {
    // Only the page that can reach maxRows reads one row more, to learn whether any remain.
    const limit = remaining <= batchSize ? remaining + 1 : batchSize
    // oxlint-disable-next-line no-await-in-loop -- each page starts after the previous page's last row
    const rows = await readPage(lastRow, limit)
    const batch = rows.slice(0, remaining)
    if (batch.length > 0) {
      // oxlint-disable-next-line no-await-in-loop -- a batch is handled before the next one is read
      await handler(batch)
      lastRow = batch.at(-1)
      remaining -= batch.length
    }
    const exhausted = rows.length < limit
    if (exhausted || remaining === 0)
      return { hasMore: !exhausted, ...(lastRow !== undefined && { lastRow }) }
  }
}
