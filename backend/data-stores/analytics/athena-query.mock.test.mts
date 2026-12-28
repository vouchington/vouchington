import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const aws = vi.hoisted(() => ({
  start: vi.fn<VitestLooseMock>(),
  getExecution: vi.fn<VitestLooseMock>(),
  getResults: vi.fn<VitestLooseMock>(),
  stop: vi.fn<VitestLooseMock>(),
}))

vi.mock<typeof import('@modules/aws/athena')>(
  import('@modules/aws/athena'),
  async importOriginal => ({
    ...(await importOriginal<typeof import('@modules/aws/athena')>()),
    startAthenaQueryExecution: aws.start,
    getAthenaQueryExecution: aws.getExecution,
    getAthenaQueryResults: aws.getResults,
    stopAthenaQueryExecution: aws.stop,
  }),
)

// A setup file already loaded the analytics package against the real Athena module; reload it so
// it binds to the mock above.
vi.resetModules()
const errors = await import('@modules/on-error')
const { queryAthena } = await import('./athena-query.mts')

describe('queryAthena', () => {
  beforeEach(() => {
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', 'voucha-analytics-test')
    vi.stubEnv('ANALYTICS_ATHENA_CATALOG', 's3tablescatalog/test-bucket')
    aws.start.mockResolvedValue({ QueryExecutionId: 'q-1' })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetAllMocks()
  })

  it('returns not_configured without calling AWS when the workgroup or catalog is unset', async () => {
    vi.stubEnv('ANALYTICS_ATHENA_CATALOG', '')
    await expect(queryAthena('SELECT n')).resolves.toEqual({ status: 'not_configured' })
    vi.stubEnv('ANALYTICS_ATHENA_CATALOG', 's3tablescatalog/test-bucket')
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', undefined)
    await expect(queryAthena('SELECT n')).resolves.toEqual({ status: 'not_configured' })
    expect(aws.start).not.toHaveBeenCalled()
  })

  it('runs the query on the analytics workgroup, catalog and database', async () => {
    aws.getExecution.mockResolvedValue({ QueryExecution: { Status: { State: 'SUCCEEDED' } } })
    aws.getResults.mockResolvedValue({
      ResultSet: {
        ResultSetMetadata: { ColumnInfo: [{ Name: 'n', Type: 'bigint' }] },
        Rows: [{ Data: [{ VarCharValue: 'n' }] }, { Data: [{ VarCharValue: '12' }] }],
      },
    })

    await expect(queryAthena('SELECT ? , ?', ["o'brien", 7])).resolves.toEqual({
      status: 'ok',
      rows: [{ n: 12 }],
    })
    expect(aws.start).toHaveBeenCalledWith({
      QueryString: 'SELECT ? , ?',
      WorkGroup: 'voucha-analytics-test',
      QueryExecutionContext: { Catalog: 's3tablescatalog/test-bucket', Database: 'analytics' },
      ExecutionParameters: ["'o''brien'", '7'],
    })
  })

  it("attaches Athena's reason as error-report context when the query fails", async () => {
    aws.getExecution.mockResolvedValue({
      QueryExecution: { Status: { State: 'FAILED', StateChangeReason: 'SYNTAX_ERROR' } },
    })
    await expect(queryAthena('bad')).rejects.toMatchObject({
      name: 'AthenaQueryError',
      extra: { queryExecutionId: 'q-1', state: 'FAILED', reason: 'SYNTAX_ERROR' },
    })
  })

  it('stops a still-running query at the given deadline', async () => {
    aws.getExecution.mockResolvedValue({ QueryExecution: { Status: { State: 'RUNNING' } } })
    aws.stop.mockResolvedValue({})

    await expect(queryAthena('slow', [], { deadlineMs: 20 })).rejects.toMatchObject({
      name: 'AthenaQueryTimeoutError',
    })
    expect(aws.stop).toHaveBeenCalledWith({ QueryExecutionId: 'q-1' })
  })

  it('reports a failed stop and rethrows the original error', async () => {
    const report = vi.spyOn(errors, 'default').mockImplementation(() => {})
    const pollError = new Error('throttled')
    const stopError = new Error('stop refused')
    aws.getExecution.mockRejectedValue(pollError)
    aws.stop.mockRejectedValue(stopError)

    await expect(queryAthena('flaky')).rejects.toBe(pollError)
    expect(aws.stop).toHaveBeenCalledWith({ QueryExecutionId: 'q-1' })
    expect(report).toHaveBeenCalledExactlyOnceWith(stopError)
  })
})
