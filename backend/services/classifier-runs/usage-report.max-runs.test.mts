import { reservedAtMs } from '@voucha/test-helpers/data-stores/psql/classifier-runs/usage-report-fixture'
import {
  createPostClassifierExecutionFixture,
  initializePostClassifierExecutionTests,
} from '@voucha/test-helpers/data-stores/psql/post-classifier/execution'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readClassifierRunUsage } from './usage-report-runs.mts'
import { classifierRunsWorkConfig } from './work-limits.mts'

describe('classifier usage report: run count guard (real PG)', () => {
  let release: (() => Promise<void>) | undefined
  beforeAll(async () => {
    release = await initializePostClassifierExecutionTests()
  })
  afterAll(async () => {
    await release?.()
  })

  it('refuses a window with more runs than the configured maximum', async () => {
    const first = await createPostClassifierExecutionFixture(true, false)
    const second = await createPostClassifierExecutionFixture(true, false)
    const window = {
      from: new Date(reservedAtMs(first.run.runId) - 1000),
      to: new Date(reservedAtMs(second.run.runId) + 1),
    }
    await classifierRunsWorkConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(classifierRunsWorkConfig, {
      usage_report_max_runs: 1,
    })
    try {
      await expect(readClassifierRunUsage(window)).rejects.toThrow('too many runs')
    } finally {
      restore()
    }

    expect((await readClassifierRunUsage(window)).map(run => run.runId)).toEqual(
      expect.arrayContaining([first.run.runId, second.run.runId]),
    )
  })
})
