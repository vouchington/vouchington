import { withTransactionOptions } from '@voucha/test-helpers'
import {
  createBoundedCursorSeriesInputForTest,
  createReadHnswSettingsProbeForTest,
} from '@voucha/test-helpers/sql-query-inputs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HNSW_SEARCH_DEFAULT_SETTINGS, readWithHnswSettings } from './hnsw-search.mts'
import { query, read, readPool, withPrimaryReads, write, writePool } from './runtime.mts'
import type { PoolClient, QueryExecutor, TransactionQuery } from './types.mts'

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

  it('stays on the caller connection and restores HNSW settings after a TransactionQuery call', async () => {
    type SettingsRow = {
      plan_cache_mode: string | null
      iterative_scan: string | null
      ef_search: string | null
      max_scan_tuples: string | null
    }
    const { before, during, after } = await withTransactionOptions({}, async transaction => {
      const readConnect = vi.spyOn(readPool, 'connect')
      const writeConnect = vi.spyOn(writePool, 'connect')
      const beforeResult = await transaction<SettingsRow>(createReadHnswSettingsProbeForTest())
      const duringResult = await readWithHnswSettings<SettingsRow>(
        createReadHnswSettingsProbeForTest(),
        HNSW_SEARCH_DEFAULT_SETTINGS,
        transaction,
      )
      const afterResult = await transaction<SettingsRow>(createReadHnswSettingsProbeForTest())
      expect(readConnect).not.toHaveBeenCalled()
      expect(writeConnect).not.toHaveBeenCalled()
      return {
        before: beforeResult.rows[0],
        during: duringResult.rows[0],
        after: afterResult.rows[0],
      }
    })
    expect(during).toEqual({
      plan_cache_mode: 'force_custom_plan',
      iterative_scan: HNSW_SEARCH_DEFAULT_SETTINGS['hnsw.iterative_scan'],
      ef_search: HNSW_SEARCH_DEFAULT_SETTINGS['hnsw.ef_search'],
      max_scan_tuples: HNSW_SEARCH_DEFAULT_SETTINGS['hnsw.max_scan_tuples'],
    })
    expect(after).toEqual(before)
  })

  it('preserves the original query error when savepoint rollback also fails', async () => {
    const queryFailure = new Error('original hnsw failure')
    const rollbackFailure = new Error('savepoint rollback failure')
    const makeFailingTransaction = (failQuery: boolean) =>
      Object.assign(
        async (input: string | { text: string }) => {
          const text = typeof input === 'string' ? input : input.text
          if (text.includes('readWithHnswSettingsRestore')) throw rollbackFailure
          if (failQuery && text.includes('boundedCursorObject')) throw queryFailure
          return { rows: [] }
        },
        { client: {} as PoolClient },
      ) as unknown as TransactionQuery

    await expect(
      readWithHnswSettings(
        createBoundedCursorSeriesInputForTest(1),
        HNSW_SEARCH_DEFAULT_SETTINGS,
        makeFailingTransaction(true),
      ),
    ).rejects.toBe(queryFailure)

    await expect(
      readWithHnswSettings(
        createBoundedCursorSeriesInputForTest(1),
        HNSW_SEARCH_DEFAULT_SETTINGS,
        makeFailingTransaction(false),
      ),
    ).rejects.toBe(rollbackFailure)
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
