import { createPlanSettingsProbeForTest } from '@voucha/test-helpers/sql-query-inputs'
import { describe, expect, it } from 'vitest'
import { HNSW_SEARCH_DEFAULT_SETTINGS, readWithHnswSettings } from './hnsw-search.mts'
import { read, readPool, write } from './runtime.mts'
import { beginTransaction } from './setup.mts'

type PlanSettings = { plan_cache_mode: string; jit: string }

describe('read pool plan mode', () => {
  it('plans reads generically with JIT off, and leaves writes on the default', async () => {
    const reads = await read<PlanSettings>(createPlanSettingsProbeForTest())
    expect(reads.rows[0]).toEqual({ plan_cache_mode: 'force_generic_plan', jit: 'off' })

    const writes = await write<PlanSettings>(createPlanSettingsProbeForTest())
    expect(writes.rows[0]).toEqual({ plan_cache_mode: 'auto', jit: 'off' })
  })

  it('is overridden by HNSW searches and serializable transactions', async () => {
    const hnsw = await readWithHnswSettings<PlanSettings>(
      createPlanSettingsProbeForTest(),
      HNSW_SEARCH_DEFAULT_SETTINGS,
    )
    expect(hnsw.rows[0]?.plan_cache_mode).toBe('force_custom_plan')

    await using transaction = await beginTransaction({ client: readPool, serializable: true })
    const serializable = await read<PlanSettings>(createPlanSettingsProbeForTest(), {
      query: transaction,
    })
    expect(serializable.rows[0]?.plan_cache_mode).toBe('force_custom_plan')
  })
})
