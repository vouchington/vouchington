import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { ANALYTICS_TABLES } from '@data-stores/analytics/tables'

const aws = vi.hoisted(() => ({
  start: vi.fn<VitestLooseMock>(),
  execution: vi.fn<VitestLooseMock>(),
  results: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@modules/aws/athena'), async original => ({
  ...(await original()),
  startAthenaQueryExecution: aws.start,
  getAthenaQueryExecution: aws.execution,
  getAthenaQueryResults: aws.results,
  stopAthenaQueryExecution: vi.fn<VitestLooseMock>(),
}))
vi.resetModules()
const { cleanupAnalyticsAthena } = await import('./cleanup-analytics-athena.mts')
const { dataRetentionConfig } = await import('./config.mts')

const errors = await import('@modules/on-error')
describe('cleanupAnalyticsAthena', () => {
  beforeEach(async () => {
    vi.spyOn(errors, 'default').mockImplementation(() => {})
    await dataRetentionConfig.waitForInitialization()
    vi.stubEnv('ANALYTICS_BACKEND', 'firehose')
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', 'test')
    vi.stubEnv('ANALYTICS_ATHENA_CATALOG', 'test')
    aws.start.mockResolvedValue({ QueryExecutionId: 'q' })
    aws.execution.mockResolvedValue({ QueryExecution: { Status: { State: 'SUCCEEDED' } } })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetAllMocks()
  })

  function enable() {
    overrideDynamicConfigFieldsForTest(dataRetentionConfig, { athena_cleanup_enabled: true })
  }

  it('leaves permanent deletes disabled by default', async () => {
    await cleanupAnalyticsAthena()
    expect(aws.start).not.toHaveBeenCalled()
    expect(errors.default).not.toHaveBeenCalled()
  })

  it('deletes strictly before each UTC cutoff and never fetches a header or rows', async () => {
    enable()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-04-02T23:59:59Z'))
    await cleanupAnalyticsAthena()
    expect(aws.start.mock.calls.map(([input]) => input.QueryString)).toEqual(
      ANALYTICS_TABLES.map(table => {
        const cutoff = ['web_click', 'auth_sessions', 'web_page_view'].includes(table)
          ? '2025-04-02'
          : '2026-01-02'
        const extra =
          table === 'web_page_view'
            ? " OR (event_date < DATE '2026-03-03' AND page_kind IS DISTINCT FROM 'landing_page')"
            : ''
        return `DELETE FROM analytics.${table} WHERE event_date < DATE '${cutoff}'${extra}`
      }),
    )
    expect(aws.results).not.toHaveBeenCalled()
    expect(errors.default).not.toHaveBeenCalled()
  })

  it('reports missing Athena configuration once', async () => {
    enable()
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', '')
    await cleanupAnalyticsAthena()
    expect(aws.start).not.toHaveBeenCalled()
    expect(errors.default).toHaveBeenCalledTimes(1)
  })

  it('reports a cancelled table and continues with the remaining tables', async () => {
    enable()
    aws.execution.mockResolvedValueOnce({
      QueryExecution: { Status: { State: 'CANCELLED', StateChangeReason: 'scan limit' } },
    })
    await cleanupAnalyticsAthena()
    expect(errors.default).toHaveBeenCalledTimes(1)
    expect(errors.default).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining(ANALYTICS_TABLES[0]) }),
    )
    expect(aws.execution).toHaveBeenCalledTimes(ANALYTICS_TABLES.length)
  })
})
