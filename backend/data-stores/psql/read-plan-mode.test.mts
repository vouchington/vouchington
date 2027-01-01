import { withPostgresPoolTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { createPlanSettingsProbeForTest } from '@voucha/test-helpers/sql-query-inputs'
import { describe, expect, it } from 'vitest'
import { HNSW_SEARCH_DEFAULT_SETTINGS, readWithHnswSettings } from './hnsw-search.mts'
import { Pool, read, readPool, writePool } from './runtime.mts'

type PlanSettings = { plan_cache_mode: string; jit: string }

describe('read pool plan mode', () => {
  it('plans reads generically with JIT off, and leaves writes on the default', async () => {
    await using reads = createStartupOptionsPool(readPool)
    await using writes = createStartupOptionsPool(writePool)

    expect(await readPlanSettings({ client: reads.pool })).toEqual({
      plan_cache_mode: 'force_generic_plan',
      jit: 'off',
    })
    expect(await readPlanSettings({ client: writes.pool })).toEqual({
      plan_cache_mode: 'auto',
      jit: 'off',
    })
  })

  it('is overridden by HNSW searches and serializable transactions', async () => {
    await using reads = createStartupOptionsPool(readPool)

    const hnsw = await withPostgresPoolTransactionForTest({ client: reads.pool }, query =>
      readWithHnswSettings<PlanSettings>(
        createPlanSettingsProbeForTest(),
        HNSW_SEARCH_DEFAULT_SETTINGS,
        query,
      ),
    )
    expect(hnsw.rows[0]?.plan_cache_mode).toBe('force_custom_plan')

    const serializable = await withPostgresPoolTransactionForTest(
      { client: reads.pool, serializable: true },
      query => readPlanSettings({ query }),
    )
    expect(serializable?.plan_cache_mode).toBe('force_custom_plan')
  })
})

async function readPlanSettings(options: Parameters<typeof read>[1]) {
  const { rows } = await read<PlanSettings>(createPlanSettingsProbeForTest(), options)
  return rows[0]
}

/**
 * The test harness puts `options` in the database URL, which replaces a pool's startup options.
 * This pool connects as the given pool does outside tests.
 */
function createStartupOptionsPool(source: typeof readPool) {
  const url = new URL(source.options.connectionString!)
  url.searchParams.delete('options')
  const pool = new Pool({ ...source.options, connectionString: url.toString(), max: 2 })
  return { pool, [Symbol.asyncDispose]: () => pool.end() }
}
