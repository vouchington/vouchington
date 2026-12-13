import { createTestUser, userScanProbe } from '@voucha/test-helpers'
import { describe, expect, it, vi } from 'vitest'

/**
 * The plan-contract registry is module state, and the backend project shares modules across test
 * files in a worker. A sibling file may already have registered these scenarios, so each test
 * registers into fresh copies of the registry and of the capture code that reads it.
 */
async function freshCapture() {
  vi.resetModules()
  const { capturePlan, captureScenarioTwice } = await import('./capture-passes.mts')
  const { registerScenarioContract } = await import('./plan-expectations.mts')
  return { capturePlan, captureScenarioTwice, registerScenarioContract }
}

function captureInput(scenarioId: string) {
  return {
    name: 'serial-function-count-test',
    // ast-grep-ignore: no-sql-in-backend-tests -- probe SQL input for EXPLAIN function-call capture self-test
    text: `/* serialFunctionCountTest */
    SELECT fn_text_to_timestamptz('2026-01-0' || value::text || 'T00:00:00Z')
    FROM generate_series(1, 3) AS value
    WHERE current_setting('max_parallel_workers_per_gather') = '0' OR value = 1`,
    values: [],
    scenarioId,
    captureIndex: 0,
    planCacheMode: 'auto' as const,
    localSettings: { max_parallel_workers_per_gather: '2' },
  }
}

describe('EXPLAIN sequential scan probes', () => {
  async function captureUsers(path: keyof typeof userScanProbe) {
    const { capturePlan, registerScenarioContract } = await freshCapture()
    const indexed = path === 'indexed'
    const scenarioId = indexed ? 'search-admin-users-email' : 'post-search-new'
    registerScenarioContract(scenarioId, { expectations: [] })
    const user = await createTestUser()
    // Capture directly so the between-pass ANALYZE never resamples the shared users table.
    return capturePlan(
      {
        name: indexed ? 'searchAdminUsers:email:force_custom_plan' : 'unindexed-users',
        scenarioId,
        captureIndex: 0,
        planCacheMode: 'force_custom_plan',
        text: userScanProbe[path],
        values: [user.id],
        // Prefer the primary key even on a freshly migrated database with only one heap page.
        localSettings: { random_page_cost: '0.1', seq_page_cost: '10' },
      },
      1,
    )
  }

  it('records that disabling sequential scans cannot avoid an unindexed users scan', async () => {
    const result = await captureUsers('unindexed')
    expect(result.probes?.no_seq_scan).toMatchObject({
      settings: { enable_seqscan: 'off' },
      avoids_target_scans: false,
    })
    expect(result.probes?.no_seq_scan).not.toHaveProperty('plan')
  })

  it('records the forced users scan cost when a baselined lookup uses the index', async () => {
    const result = await captureUsers('indexed')
    expect(result.probes?.force_seq_scan).toMatchObject({
      scan_costs: { users: expect.any(Number) },
    })
    expect(result.probes?.force_seq_scan).not.toHaveProperty('plan')
  })
})

describe('EXPLAIN function-call capture', () => {
  it('counts a capped scenario in a serial replay while retaining the original plan', async () => {
    const { captureScenarioTwice, registerScenarioContract } = await freshCapture()
    const scenarioId = 'post-search-new'
    registerScenarioContract(scenarioId, {
      expectations: [{ kind: 'maxFunctionCalls', function: 'fn_text_to_timestamptz', max: 3 }],
    })
    const input = captureInput(scenarioId)
    const first = [] as Awaited<ReturnType<typeof captureScenarioTwice>>[number][]
    const second = await captureScenarioTwice([input], result => first.push(result))

    for (const result of [...first, ...second]) {
      expect(result.function_calls_serial).toBe(true)
      expect(result.function_calls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ funcname: 'fn_text_to_timestamptz', calls: 3 }),
        ]),
      )
      expect((result.plan as { Plan: { 'Actual Rows': number } }).Plan['Actual Rows']).toBe(1)
    }
  })

  it('keeps uncapped function counts and plan on the caller settings', async () => {
    const { captureScenarioTwice, registerScenarioContract } = await freshCapture()
    const scenarioId = 'post-metrics-batch'
    registerScenarioContract(scenarioId, { expectations: [] })
    const input = captureInput(scenarioId)
    const first = [] as Awaited<ReturnType<typeof captureScenarioTwice>>[number][]
    const second = await captureScenarioTwice([input], result => first.push(result))

    for (const result of [...first, ...second]) {
      expect(result.function_calls_serial).toBeUndefined()
      expect(result.function_calls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ funcname: 'fn_text_to_timestamptz', calls: 1 }),
        ]),
      )
      expect((result.plan as { Plan: { 'Actual Rows': number } }).Plan['Actual Rows']).toBe(1)
    }
  })
})
