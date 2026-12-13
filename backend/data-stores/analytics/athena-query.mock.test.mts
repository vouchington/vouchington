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
const { AthenaQueryTimeoutError, convertAthenaValue, queryAthena, toAthenaParameter } =
  await import('./athena-query.mts')

const FAST = { initialPollMs: 1, maxPollMs: 2 }

function succeeded() {
  return { QueryExecution: { Status: { State: 'SUCCEEDED' } } }
}

function resultPage(columns: Array<[string, string]>, rows: string[][], NextToken?: string) {
  return {
    NextToken,
    ResultSet: {
      ResultSetMetadata: {
        ColumnInfo: columns.map(([Name, Type]) => ({ Name, Label: Name, Type })),
      },
      Rows: [
        { Data: columns.map(([Name]) => ({ VarCharValue: Name })) },
        ...rows.map(row => ({ Data: row.map(VarCharValue => ({ VarCharValue })) })),
      ],
    },
  }
}

describe('queryAthena', () => {
  beforeEach(() => {
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', 'voucha-analytics-test')
    vi.stubEnv('ANALYTICS_ATHENA_CATALOG', 's3tablescatalog/test-bucket')
    aws.start.mockResolvedValue({ QueryExecutionId: 'q-1' })
    aws.stop.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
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

  it('starts the query on the workgroup and catalog with quoted positional parameters', async () => {
    aws.getExecution.mockResolvedValue(succeeded())
    aws.getResults.mockResolvedValue(resultPage([['n', 'bigint']], [['1']]))

    await queryAthena('SELECT ? , ?', ["o'brien", 7], FAST)

    expect(aws.start).toHaveBeenCalledWith({
      QueryString: 'SELECT ? , ?',
      WorkGroup: 'voucha-analytics-test',
      QueryExecutionContext: { Catalog: 's3tablescatalog/test-bucket', Database: 'analytics' },
      ExecutionParameters: ["'o''brien'", '7'],
    })
  })

  it('polls until the query succeeds, then converts typed columns and drops the header row', async () => {
    aws.getExecution
      .mockResolvedValueOnce({ QueryExecution: { Status: { State: 'QUEUED' } } })
      .mockResolvedValueOnce({ QueryExecution: { Status: { State: 'RUNNING' } } })
      .mockResolvedValueOnce(succeeded())
    aws.getResults.mockResolvedValue(
      resultPage(
        [
          ['visits', 'bigint'],
          ['ratio', 'double'],
          ['day', 'date'],
          ['label', 'varchar'],
        ],
        [['12', '0.25', '2026-12-01', 'direct']],
      ),
    )

    const outcome = await queryAthena('SELECT n', [], FAST)

    expect(outcome).toEqual({
      status: 'ok',
      rows: [{ visits: 12, ratio: 0.25, day: '2026-12-01', label: 'direct' }],
    })
    expect(aws.getExecution).toHaveBeenCalledTimes(3)
  })

  it('pages results and keeps the first row of later pages', async () => {
    aws.getExecution.mockResolvedValue(succeeded())
    aws.getResults
      .mockResolvedValueOnce(resultPage([['n', 'integer']], [['1'], ['2']], 'next'))
      .mockResolvedValueOnce({
        ResultSet: { Rows: [{ Data: [{ VarCharValue: '3' }] }] },
      })

    const outcome = await queryAthena('SELECT n', [], FAST)

    expect(outcome).toEqual({ status: 'ok', rows: [{ n: 1 }, { n: 2 }, { n: 3 }] })
    expect(aws.getResults).toHaveBeenLastCalledWith(
      expect.objectContaining({ QueryExecutionId: 'q-1', NextToken: 'next' }),
    )
  })

  it('throws with the reason when the query fails or is cancelled', async () => {
    aws.getExecution.mockResolvedValue({
      QueryExecution: { Status: { State: 'FAILED', StateChangeReason: 'SYNTAX_ERROR' } },
    })
    await expect(queryAthena('bad', [], FAST)).rejects.toMatchObject({
      name: 'AthenaQueryError',
      state: 'FAILED',
      reason: 'SYNTAX_ERROR',
      extra: { queryExecutionId: 'q-1', state: 'FAILED', reason: 'SYNTAX_ERROR' },
    })
    expect(aws.stop).not.toHaveBeenCalled()

    aws.getExecution.mockResolvedValue({ QueryExecution: { Status: { State: 'CANCELLED' } } })
    await expect(queryAthena('bad', [], FAST)).rejects.toMatchObject({
      name: 'AthenaQueryError',
      state: 'CANCELLED',
      reason: undefined,
    })
  })

  it('stops the query and throws a timeout error when the deadline passes', async () => {
    aws.getExecution.mockResolvedValue({ QueryExecution: { Status: { State: 'RUNNING' } } })

    await expect(queryAthena('slow', [], { ...FAST, deadlineMs: 20 })).rejects.toBeInstanceOf(
      AthenaQueryTimeoutError,
    )
    expect(aws.stop).toHaveBeenCalledWith({ QueryExecutionId: 'q-1' })
  })

  it('stops the query and rethrows the original error when polling throws', async () => {
    aws.getExecution.mockRejectedValue(new Error('throttled'))

    await expect(queryAthena('flaky', [], FAST)).rejects.toThrow('throttled')
    expect(aws.stop).toHaveBeenCalledWith({ QueryExecutionId: 'q-1' })
  })

  it('rejects a result larger than the row bound', async () => {
    aws.getExecution.mockResolvedValue(succeeded())
    aws.getResults.mockResolvedValue(resultPage([['n', 'integer']], [['1'], ['2'], ['3']]))

    await expect(queryAthena('SELECT n', [], { ...FAST, maxRows: 2 })).rejects.toThrow(
      /exceeded 2 rows/,
    )
  })
})

describe('Athena value conversion', () => {
  it('converts numbers and booleans by type and leaves everything else a string', () => {
    expect(convertAthenaValue('bigint', '5')).toBe(5)
    expect(convertAthenaValue('integer', '5')).toBe(5)
    expect(convertAthenaValue('double', '1.5')).toBe(1.5)
    expect(convertAthenaValue('boolean', 'true')).toBe(true)
    expect(convertAthenaValue('date', '2026-12-01')).toBe('2026-12-01')
    expect(convertAthenaValue('varchar', 'x')).toBe('x')
    expect(convertAthenaValue('bigint', undefined)).toBeNull()
  })

  it('quotes strings and rejects non-finite numbers as parameters', () => {
    expect(toAthenaParameter("a'b")).toBe("'a''b'")
    expect(toAthenaParameter(3)).toBe('3')
    expect(() => toAthenaParameter(Number.NaN)).toThrow(TypeError)
  })
})
