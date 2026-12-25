import { describe, expect, it, vi } from 'vitest'
import { createBoundedCursorSeriesInputForTest } from '@voucha/test-helpers/sql-query-inputs'
import { createAsyncGeneratorFromCursor } from './cursors.mts'
import { runWithCapturedQueries } from './query-capture.mts'

describe('cursor reads', () => {
  it('caps rows, reports remaining work, and captures the bounded query once', async () => {
    const onComplete = vi.fn<(progress: { rowsRead: number }) => void>()
    const { result: ids, queries } = await runWithCapturedQueries(async () => {
      const rows: number[] = []
      for await (const row of createAsyncGeneratorFromCursor<{ id: number }>(
        createBoundedCursorSeriesInputForTest(),
        { batchSize: 1, maxRows: 2, onComplete },
      ))
        rows.push(row.id)
      return rows
    })

    expect(ids).toEqual([1, 2])
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({
      rowsRead: 2,
      hasMore: true,
      lastRow: { id: 2 },
    })
    expect(queries).toEqual([
      expect.objectContaining({
        text: expect.stringContaining('bounded_cursor_rows LIMIT $2'),
        values: [4, 3],
      }),
    ])
  })
})
