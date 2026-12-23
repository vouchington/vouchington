import { describe, expect, it, vi } from 'vitest'
import {
  createBoundedCursorSeriesInputForTest,
  BOUNDED_CURSOR_SERIES_QUERY_FOR_TEST,
} from '@voucha/test-helpers/sql-query-inputs'
import { readBoundedCursorConnectionProbeForTest } from '@voucha/test-helpers/bounded-cursor'
import { createAsyncGeneratorFromCursor, resolveCursorOptionsFromQueryOptions } from './setup.mts'
import type { PoolClient, QueryExecutor, TransactionQuery } from './types.mts'

describe('bounded cursor execution', () => {
  it('preserves the underlying fetch default for complete generators without options', async () => {
    const rows: number[] = []
    for await (const row of createAsyncGeneratorFromCursor<{ id: number }>(
      createBoundedCursorSeriesInputForTest(2),
    ))
      rows.push(row.id)
    expect(rows).toEqual([1, 2])
  })
  it('caps SQLInput reads with second-argument options and reports remaining work', async () => {
    const rows: number[] = []
    const onComplete = vi.fn<(progress: { rowsRead: number }) => void>()
    for await (const row of createAsyncGeneratorFromCursor<{ id: number }>(
      createBoundedCursorSeriesInputForTest(),
      { batchSize: 1, maxRows: 2, onComplete },
    ))
      rows.push(row.id)
    expect(rows).toEqual([1, 2])
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({
      rowsRead: 2,
      hasMore: true,
      lastRow: { id: 2 },
    })
  })

  it('supports explicit values and reports a drained final page', async () => {
    const rows: number[] = []
    const onComplete = vi.fn<(progress: { rowsRead: number }) => void>()
    for await (const row of createAsyncGeneratorFromCursor<{ id: number }>(
      BOUNDED_CURSOR_SERIES_QUERY_FOR_TEST,
      [2],
      { batchSize: 3, maxRows: 3, onComplete },
    ))
      rows.push(row.id)
    expect(rows).toEqual([1, 2])
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({
      rowsRead: 2,
      hasMore: false,
      lastRow: { id: 2 },
    })
  })

  it('closes an early-stopped cursor and conservatively reports remaining work', async () => {
    let progress: unknown
    for await (const row of createAsyncGeneratorFromCursor<{ id: number }>(
      createBoundedCursorSeriesInputForTest(),
      {
        batchSize: 1,
        maxRows: 3,
        onComplete: result => {
          progress = result
        },
      },
    )) {
      expect(row.id).toBe(1)
      break
    }
    expect(progress).toEqual({ rowsRead: 1, hasMore: true, lastRow: { id: 1 } })
    expect(await readBoundedCursorConnectionProbeForTest()).toEqual([{ ready: 1 }])
  })

  it('rejects a row cap whose lookahead exceeds safe integer precision', async () => {
    await expect(
      createAsyncGeneratorFromCursor(createBoundedCursorSeriesInputForTest(), {
        maxRows: Number.MAX_SAFE_INTEGER,
      }).next(),
    ).rejects.toThrow('maxRows')
  })
  it.each([0, -1, 1.5, Number.POSITIVE_INFINITY])(
    'rejects invalid batch and row bounds %s before reading',
    async value => {
      await expect(
        createAsyncGeneratorFromCursor(createBoundedCursorSeriesInputForTest(), {
          batchSize: value,
          maxRows: 1,
        }).next(),
      ).rejects.toThrow('batchSize')
      await expect(
        createAsyncGeneratorFromCursor(createBoundedCursorSeriesInputForTest(), {
          batchSize: 1,
          maxRows: value,
        }).next(),
      ).rejects.toThrow('maxRows')
    },
  )

  it('resolves cursor options from QueryOptions and rejects executors without a client', () => {
    expect(resolveCursorOptionsFromQueryOptions({}, 100)).toEqual({
      batchSize: 100,
      readOnly: true,
    })
    const fakeClient = {} as PoolClient
    const txQuery = Object.assign(() => Promise.resolve({ rows: [] }), {
      client: fakeClient,
    }) as unknown as TransactionQuery
    expect(resolveCursorOptionsFromQueryOptions({ query: txQuery }, 50)).toEqual({
      batchSize: 50,
      readOnly: false,
      client: fakeClient,
    })
    const bareExecutor = (() => Promise.resolve({ rows: [] })) as unknown as QueryExecutor
    expect(() => resolveCursorOptionsFromQueryOptions({ query: bareExecutor }, 50)).toThrow(
      'Cursor read requires query.client to preserve transaction visibility',
    )
  })
})
