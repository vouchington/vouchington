import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { ANALYTICS_TABLES } from '@data-stores/analytics/tables'

const aws = vi.hoisted(() => ({
  start: vi.fn<VitestLooseMock>(),
  execution: vi.fn<VitestLooseMock>(),
  results: vi.fn<VitestLooseMock>(),
  stop: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@modules/aws/athena'), async original => ({
  ...(await original()),
  startAthenaQueryExecution: aws.start,
  getAthenaQueryExecution: aws.execution,
  getAthenaQueryResults: aws.results,
  stopAthenaQueryExecution: aws.stop,
}))
vi.resetModules()
const { cleanupAnalyticsAthena, seedAthenaRetention } =
  await import('./cleanup-analytics-athena.mts')
const { dataRetentionConfig } = await import('./config.mts')

const { psql } = await import('@queues/psql/queues')
const { workerQueueCommandClient } = await import('@data-stores/valkey-glide-mq')
const { athenaProgressKey } = await import('@data-stores/valkey-glide-mq/athena-retention-progress')
const runDate = '2026-04-02'
const timestamp = Date.parse(`${runDate}T23:59:59Z`)
const first = { runDate, table: ANALYTICS_TABLES[0] }
const jobId = (index: number) => `athena-retention__${runDate}__${ANALYTICS_TABLES[index]}`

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

  afterEach(async () => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetAllMocks()
    await workerQueueCommandClient.del([athenaProgressKey(runDate)])
    await Promise.all(ANALYTICS_TABLES.map(async (_, i) => (await psql.getJob(jobId(i)))?.remove()))
  })

  function enable() {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, { athena_cleanup_enabled: true }),
    )
  }

  it('leaves permanent deletes disabled by default', async () => {
    await seedAthenaRetention(timestamp)
    expect(await psql.getJob(jobId(0))).toBeFalsy()
    await cleanupAnalyticsAthena(first)
    expect(await psql.getJob(jobId(1))).toBeFalsy()
    expect(aws.start).not.toHaveBeenCalled()
    expect(errors.default).not.toHaveBeenCalled()
  })

  it('deletes strictly before each UTC cutoff and never fetches a header or rows', async () => {
    enable()
    vi.useFakeTimers({ toFake: ['Date'] })
    const add = vi.spyOn(psql, 'add')
    vi.setSystemTime(timestamp)
    await seedAthenaRetention(timestamp)
    vi.setSystemTime(timestamp + 2_000)
    for (const [i, table] of ANALYTICS_TABLES.entries()) {
      const job = await psql.getJob(jobId(i))
      expect(job?.name).toBe('continueAthenaRetention')
      expect(job?.data).toEqual({ runDate, table })
      await cleanupAnalyticsAthena({ runDate, table })
      expect(aws.start).toHaveBeenCalledTimes(i + 1)
    }
    await seedAthenaRetention(timestamp)
    await cleanupAnalyticsAthena(first)
    expect(add).toHaveBeenCalledTimes(ANALYTICS_TABLES.length)
    expect(aws.start.mock.calls.map(([input]) => input.QueryString)).toMatchSnapshot()
    expect(aws.results).not.toHaveBeenCalled()
    expect(errors.default).not.toHaveBeenCalled()
  })

  it('reports missing Athena configuration once', async () => {
    enable()
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', '')
    await cleanupAnalyticsAthena(first)
    expect(await psql.getJob(jobId(1))).toBeFalsy()
    expect(aws.start).not.toHaveBeenCalled()
    expect(errors.default).toHaveBeenCalledTimes(1)
  })

  it('reports a cancelled table and continues with the remaining tables', async () => {
    enable()
    aws.execution.mockResolvedValueOnce({
      QueryExecution: { Status: { State: 'CANCELLED', StateChangeReason: 'scan limit' } },
    })
    await cleanupAnalyticsAthena(first)
    expect(errors.default).toHaveBeenCalledTimes(1)
    expect(errors.default).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining(ANALYTICS_TABLES[0]) }),
    )
    expect(aws.execution).toHaveBeenCalledTimes(1)
    expect((await psql.getJob(jobId(1)))?.data).toEqual({ runDate, table: ANALYTICS_TABLES[1] })
  })

  it('stops a timed-out query and admits the next table', async () => {
    enable()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(timestamp)
    aws.stop.mockResolvedValue(undefined)
    aws.execution.mockImplementationOnce(async () => {
      vi.setSystemTime(timestamp + 60_001)
      return { QueryExecution: { Status: { State: 'RUNNING' } } }
    })
    await cleanupAnalyticsAthena(first)
    expect(aws.stop).toHaveBeenCalledWith({ QueryExecutionId: 'q' })
    expect(errors.default).toHaveBeenCalledOnce()
    expect(await psql.getJob(jobId(1))).toBeTruthy()
  })

  it('stops when disabled between jobs', async () => {
    enable()
    await cleanupAnalyticsAthena(first)
    expect(await psql.getJob(jobId(1))).toBeTruthy()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(dataRetentionConfig, { athena_cleanup_enabled: false }),
    )
    await cleanupAnalyticsAthena({ runDate, table: ANALYTICS_TABLES[1] })
    expect(aws.start).toHaveBeenCalledOnce()
    expect(await psql.getJob(jobId(2))).toBeFalsy()
  })

  it('rejects unknown tables before executing SQL', async () => {
    enable()
    await expect(cleanupAnalyticsAthena({ runDate, table: 'other' as never })).rejects.toThrow(
      'Unknown Athena retention table',
    )
    expect(aws.start).not.toHaveBeenCalled()
  })

  it('resumes a missed handoff and collapses repeated seeds and deliveries', async () => {
    enable()
    const add = vi.spyOn(psql, 'add')
    add.mockRejectedValueOnce(new Error('admission failed'))
    await expect(cleanupAnalyticsAthena(first)).rejects.toThrow('admission failed')
    await cleanupAnalyticsAthena(first)
    await cleanupAnalyticsAthena(first)
    await seedAthenaRetention(timestamp)
    expect(aws.start).toHaveBeenCalledOnce()
    expect(await psql.getJob(jobId(0))).toBeFalsy()
    expect(await psql.getJob(jobId(1))).toBeTruthy()
    expect(await add.mock.results.at(-1)?.value).toBeNull()
  })
})
