import { withTransactionOptions } from '@voucha/test-helpers'
import {
  createFailingStatementForTest,
  createPlanSettingsProbeForTest,
} from '@voucha/test-helpers/sql-query-inputs'
import { observeTestPostgresClientQueries } from '@voucha/test-helpers/postgres-query-pool-observer'
import { describe, expect, it } from 'vitest'
import { withCustomPlan } from './custom-plan-read.mts'
import { HNSW_SEARCH_DEFAULT_SETTINGS, readWithHnswSettings } from './hnsw-search.mts'
import { Pool, read, readPool, withPrimaryReads, write } from './runtime.mts'
import { beginTransaction } from './setup.mts'
import type { QueryExecutor, QueryOptions } from './types.mts'

type PlanSettings = { plan_cache_mode: string; jit: string }

async function readPlanSettings(options: QueryOptions = {}) {
  const { rows } = await read<PlanSettings>(createPlanSettingsProbeForTest(), options)
  return rows[0]
}

async function readPlanCacheMode(options: QueryOptions = {}) {
  return (await readPlanSettings(options))?.plan_cache_mode
}

describe('read pool plan mode', () => {
  it('plans reads generically with JIT off, and leaves writes on the default', async () => {
    expect(await readPlanSettings()).toEqual({ plan_cache_mode: 'force_generic_plan', jit: 'off' })

    const { rows } = await write<PlanSettings>(createPlanSettingsProbeForTest())
    expect(rows[0]).toEqual({ plan_cache_mode: 'auto', jit: 'off' })
  })

  it('is overridden by HNSW searches and serializable transactions', async () => {
    const hnsw = await readWithHnswSettings<PlanSettings>(
      createPlanSettingsProbeForTest(),
      HNSW_SEARCH_DEFAULT_SETTINGS,
    )
    expect(hnsw.rows[0]?.plan_cache_mode).toBe('force_custom_plan')

    await using transaction = await beginTransaction({ client: readPool, serializable: true })
    expect(await readPlanCacheMode({ query: transaction })).toBe('force_custom_plan')
  })
})

describe('withCustomPlan', () => {
  it('forces the custom plan for the statement only, on the connection that ran it', async () => {
    await using pool = createSingleReadConnectionPool()

    expect(await readPlanCacheMode(withCustomPlan({ client: pool.pool }))).toBe('force_custom_plan')
    expect(await readPlanCacheMode({ client: pool.pool })).toBe('force_generic_plan')
  })

  it('does not leak the mode after the statement fails', async () => {
    await using pool = createSingleReadConnectionPool()

    await expect(
      read(createFailingStatementForTest(), withCustomPlan({ client: pool.pool })),
    ).rejects.toThrow('division by zero')
    expect(await readPlanCacheMode({ client: pool.pool })).toBe('force_generic_plan')
  })

  it('opens its transaction on the read pool', async () => {
    const { result, queries } = await observeTestPostgresClientQueries(() =>
      readPlanCacheMode(withCustomPlan()),
    )

    expect(result).toBe('force_custom_plan')
    expect(new Set(queries.map(query => query.pool))).toEqual(new Set(['read']))
  })

  it('leaves a writer-bound read on the writer without a transaction', async () => {
    const { result, queries } = await observeTestPostgresClientQueries(async () => [
      await withPrimaryReads(() => readPlanCacheMode(withCustomPlan())),
      await readPlanCacheMode(withCustomPlan({ readOnly: false })),
    ])

    expect(result).toEqual(['auto', 'auto'])
    expect(queries.filter(query => query.text.includes('withCustomPlan'))).toEqual([])
  })

  it("stays on the caller's transaction and restores its mode", async () => {
    await using transaction = await beginTransaction({ client: readPool })

    expect(await readPlanCacheMode(withCustomPlan({ query: transaction }))).toBe(
      'force_custom_plan',
    )
    expect(await readPlanCacheMode({ query: transaction })).toBe('force_generic_plan')
  })

  it("surfaces the statement's own error from a caller's transaction", async () => {
    await expect(
      withTransactionOptions({}, transaction =>
        read(createFailingStatementForTest(), withCustomPlan({ query: transaction })),
      ),
    ).rejects.toThrow('division by zero')
  })

  it('leaves a bare executor and a borrowed client to run the statement themselves', async () => {
    const bareExecutor = (() => Promise.resolve({ rows: [] })) as unknown as QueryExecutor
    expect(withCustomPlan({ query: bareExecutor }).query).toBe(bareExecutor)

    await using pool = createSingleReadConnectionPool()
    const client = await pool.pool.connect()
    try {
      expect(await readPlanCacheMode(withCustomPlan({ client }))).toBe('force_generic_plan')
    } finally {
      client.release()
    }
  })
})

function createSingleReadConnectionPool() {
  const pool = new Pool({ ...readPool.options, max: 1 })
  return { pool, [Symbol.asyncDispose]: () => pool.end() }
}
