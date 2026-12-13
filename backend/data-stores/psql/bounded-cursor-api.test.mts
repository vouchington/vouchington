import { describe, expect, it, vi } from 'vitest'
import {
  createBoundedCursorSeriesInputForTest,
  BOUNDED_CURSOR_SERIES_QUERY_FOR_TEST,
} from '@voucha/test-helpers/sql-query-inputs'
import { readBoundedCursorConnectionProbeForTest } from '@voucha/test-helpers/bounded-cursor'
import {
  createAsyncGeneratorFromCursor,
  executeHandlerWithCursorInBatches,
  resolveCursorOptionsFromQueryOptions,
} from './setup.mts'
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
  it('reports progress after SQLInput handlers with second-argument options', async () => {
    const handler = vi
      .fn<(batch: readonly { id: number }[]) => Promise<void>>()
      .mockResolvedValue(undefined)
    const onComplete = vi.fn<(progress: { rowsRead: number }) => void>()
    const result = await executeHandlerWithCursorInBatches<{ id: number }>(
      createBoundedCursorSeriesInputForTest(),
      {
        batchSize: 1,
        maxRows: 2,
        handler,
        onComplete,
      },
    )
    expect(handler.mock.calls.map(([batch]) => batch)).toEqual([[{ id: 1 }], [{ id: 2 }]])
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ rowsRead: 2 }))
    expect(handler.mock.invocationCallOrder[1]!).toBeLessThan(
      onComplete.mock.invocationCallOrder[0]!,
    )
    expect(result).toEqual({ rowsRead: 2, hasMore: true, lastRow: { id: 2 } })
  })

  it('supports explicit values and reports a drained final page', async () => {
    const handler = vi
      .fn<(batch: readonly { id: number }[]) => Promise<void>>()
      .mockResolvedValue(undefined)
    const onComplete = vi.fn<() => void>()
    const result = await executeHandlerWithCursorInBatches<{ id: number }>(
      BOUNDED_CURSOR_SERIES_QUERY_FOR_TEST,
      [2],
      {
        batchSize: 3,
        maxRows: 3,
        handler,
        onComplete,
      },
    )
    expect(handler.mock.calls.map(([batch]) => batch)).toEqual([[{ id: 1 }, { id: 2 }]])
    expect(result).toEqual({ rowsRead: 2, hasMore: false, lastRow: { id: 2 } })
    expect(onComplete).toHaveBeenCalledTimes(1)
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

  it('does not acknowledge completion when a handler fails', async () => {
    let completed = false
    await expect(
      executeHandlerWithCursorInBatches<{ id: number }>(createBoundedCursorSeriesInputForTest(1), {
        batchSize: 1,
        maxRows: 1,
        handler: async () => {
          throw new Error('handler failed')
        },
        onComplete: () => {
          completed = true
        },
      }),
    ).rejects.toThrow('handler failed')
    expect(completed).toBe(false)
  })
  it('requires a batch size for handler execution', async () => {
    await expect(
      executeHandlerWithCursorInBatches(createBoundedCursorSeriesInputForTest(), {
        maxRows: 1,
        handler: async () => {},
      }),
    ).rejects.toThrow('batchSize')
  })
  it('rejects a row cap whose lookahead exceeds safe integer precision', async () => {
    await expect(
      executeHandlerWithCursorInBatches(createBoundedCursorSeriesInputForTest(), {
        batchSize: 1,
        maxRows: Number.MAX_SAFE_INTEGER,
        handler: async () => {},
      }),
    ).rejects.toThrow('maxRows')
  })
  it.each([0, -1, 1.5, Number.POSITIVE_INFINITY])(
    'rejects invalid batch and row bounds %s before invoking handlers',
    async value => {
      let handled = false
      const handler = async () => {
        handled = true
      }
      await expect(
        executeHandlerWithCursorInBatches(createBoundedCursorSeriesInputForTest(), {
          batchSize: value,
          maxRows: 1,
          handler,
        }),
      ).rejects.toThrow('batchSize')
      await expect(
        executeHandlerWithCursorInBatches(createBoundedCursorSeriesInputForTest(), {
          batchSize: 1,
          maxRows: value,
          handler,
        }),
      ).rejects.toThrow('maxRows')
      expect(handled).toBe(false)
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
