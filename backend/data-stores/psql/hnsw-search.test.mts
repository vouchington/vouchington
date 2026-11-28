import { withTransactionOptions } from '@voucha/test-helpers'
import { createBoundedCursorSeriesInputForTest } from '@voucha/test-helpers/sql-query-inputs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HNSW_SEARCH_DEFAULT_SETTINGS, readWithHnswSettings } from './hnsw-search.mts'
import { query, read, readPool, withPrimaryReads, write, writePool } from './runtime.mts'
import type { QueryExecutor } from './types.mts'

describe('readWithHnswSettings pool and transaction routing', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('routes default read executor to readPool and honours withPrimaryReads', async () => {
    const readConnect = vi.spyOn(readPool, 'connect')
    const writeConnect = vi.spyOn(writePool, 'connect')

    const replica = await readWithHnswSettings<{ id: number }>(
      createBoundedCursorSeriesInputForTest(1),
      HNSW_SEARCH_DEFAULT_SETTINGS,
    )
    expect(replica.rows).toEqual([{ id: 1 }])
    expect(readConnect).toHaveBeenCalledTimes(1)
    expect(writeConnect).not.toHaveBeenCalled()

    readConnect.mockClear()
    writeConnect.mockClear()

    const primaryScoped = await withPrimaryReads(() =>
      readWithHnswSettings<{ id: number }>(
        createBoundedCursorSeriesInputForTest(1),
        HNSW_SEARCH_DEFAULT_SETTINGS,
        read,
      ),
    )
    expect(primaryScoped.rows).toEqual([{ id: 1 }])
    expect(writeConnect).toHaveBeenCalledTimes(1)
    expect(readConnect).not.toHaveBeenCalled()
  })

  it('routes write and query executors to writePool', async () => {
    const readConnect = vi.spyOn(readPool, 'connect')
    const writeConnect = vi.spyOn(writePool, 'connect')

    const fromWrite = await readWithHnswSettings<{ id: number }>(
      createBoundedCursorSeriesInputForTest(1),
      HNSW_SEARCH_DEFAULT_SETTINGS,
      write,
    )
    expect(fromWrite.rows).toEqual([{ id: 1 }])
    expect(writeConnect).toHaveBeenCalledTimes(1)
    expect(readConnect).not.toHaveBeenCalled()

    writeConnect.mockClear()
    const fromQuery = await readWithHnswSettings<{ id: number }>(
      createBoundedCursorSeriesInputForTest(1),
      HNSW_SEARCH_DEFAULT_SETTINGS,
      query,
    )
    expect(fromQuery.rows).toEqual([{ id: 1 }])
    expect(writeConnect).toHaveBeenCalledTimes(1)
    expect(readConnect).not.toHaveBeenCalled()
  })

  it('stays on the caller connection and transaction for an active TransactionQuery', async () => {
    const result = await withTransactionOptions({}, async transaction => {
      const readConnect = vi.spyOn(readPool, 'connect')
      const writeConnect = vi.spyOn(writePool, 'connect')
      const rows = await readWithHnswSettings<{ id: number }>(
        createBoundedCursorSeriesInputForTest(1),
        HNSW_SEARCH_DEFAULT_SETTINGS,
        transaction,
      )
      expect(readConnect).not.toHaveBeenCalled()
      expect(writeConnect).not.toHaveBeenCalled()
      return rows
    })
    expect(result.rows).toEqual([{ id: 1 }])
  })

  it('rejects a bare QueryExecutor without a pool identity or transaction client', async () => {
    const bareExecutor = (() => Promise.resolve({ rows: [] })) as unknown as QueryExecutor
    await expect(
      readWithHnswSettings(
        createBoundedCursorSeriesInputForTest(1),
        HNSW_SEARCH_DEFAULT_SETTINGS,
        bareExecutor,
      ),
    ).rejects.toThrow('requires read, write, query, or a TransactionQuery with client')
  })
})
