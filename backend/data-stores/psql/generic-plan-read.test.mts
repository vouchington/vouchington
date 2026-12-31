import { withTransactionOptions } from '@voucha/test-helpers'
import {
  createFailingStatementForTest,
  createReadHnswSettingsProbeForTest,
} from '@voucha/test-helpers/sql-query-inputs'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { withGenericPlan } from './generic-plan-read.mts'
import { Pool, read, readPool, withPrimaryReads, writePool } from './runtime.mts'
import type { QueryExecutor, QueryOptions } from './types.mts'

async function readPlanCacheMode(options: QueryOptions = {}) {
  const { rows } = await read<{ plan_cache_mode: string }>(
    createReadHnswSettingsProbeForTest(),
    options,
  )
  return rows[0]?.plan_cache_mode
}

describe('withGenericPlan', () => {
  // The first connect of a process restores each pool's own `connect`, which would drop a spy.
  beforeAll(async () => {
    await readPlanCacheMode()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('forces the generic plan for the statement only, on the connection that ran it', async () => {
    await using pool = createSingleConnectionPool()

    expect(await readPlanCacheMode(withGenericPlan({ client: pool.pool }))).toBe(
      'force_generic_plan',
    )
    expect(await readPlanCacheMode({ client: pool.pool })).toBe('auto')
  })

  it('does not leak the mode after the statement fails', async () => {
    await using pool = createSingleConnectionPool()

    await expect(
      read(createFailingStatementForTest(), withGenericPlan({ client: pool.pool })),
    ).rejects.toThrow('division by zero')
    expect(await readPlanCacheMode({ client: pool.pool })).toBe('auto')
  })

  it('uses the read pool, and the writer under withPrimaryReads or readOnly false', async () => {
    const readConnect = vi.spyOn(readPool, 'connect')
    const writeConnect = vi.spyOn(writePool, 'connect')

    expect(await readPlanCacheMode(withGenericPlan())).toBe('force_generic_plan')
    expect(readConnect).toHaveBeenCalledTimes(1)
    expect(writeConnect).not.toHaveBeenCalled()

    readConnect.mockClear()
    const options = withGenericPlan()
    expect(await withPrimaryReads(() => readPlanCacheMode(options))).toBe('force_generic_plan')
    expect(await readPlanCacheMode(withGenericPlan({ readOnly: false }))).toBe('force_generic_plan')
    expect(writeConnect).toHaveBeenCalledTimes(2)
    expect(readConnect).not.toHaveBeenCalled()
  })

  it("stays on the caller's transaction and restores its mode", async () => {
    const modes = await withTransactionOptions({}, async transaction => {
      const readConnect = vi.spyOn(readPool, 'connect')
      const writeConnect = vi.spyOn(writePool, 'connect')
      const during = await readPlanCacheMode(withGenericPlan({ query: transaction }))
      const after = await readPlanCacheMode({ query: transaction })
      expect(readConnect).not.toHaveBeenCalled()
      expect(writeConnect).not.toHaveBeenCalled()
      return { during, after }
    })
    expect(modes).toEqual({ during: 'force_generic_plan', after: 'auto' })
  })

  it("surfaces the statement's own error from a caller's transaction", async () => {
    await expect(
      withTransactionOptions({}, transaction =>
        read(createFailingStatementForTest(), withGenericPlan({ query: transaction })),
      ),
    ).rejects.toThrow('division by zero')
  })

  it('leaves a bare executor and a borrowed client to run the statement themselves', async () => {
    const bareExecutor = (() => Promise.resolve({ rows: [] })) as unknown as QueryExecutor
    expect(withGenericPlan({ query: bareExecutor }).query).toBe(bareExecutor)

    await using pool = createSingleConnectionPool()
    const client = await pool.pool.connect()
    try {
      expect(await readPlanCacheMode(withGenericPlan({ client }))).toBe('auto')
    } finally {
      client.release()
    }
  })
})

function createSingleConnectionPool() {
  const pool = new Pool({ connectionString: readPool.options.connectionString, max: 1 })
  return { pool, [Symbol.asyncDispose]: () => pool.end() }
}
