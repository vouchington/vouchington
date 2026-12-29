import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTestLandingPage,
  createTestLandingPageProfileLinkItem,
  createTestUserDirect,
} from '@voucha/test-helpers'
import { v7 } from 'uuid'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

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

// A setup file already loaded the service against the real Athena module; reload it.
vi.resetModules()
const { computeLandingPageAnalytics, refreshLandingPageAnalytics } =
  await import('./compute-analytics.mts')
const { readCachedLandingPageAnalytics } = await import('./cache.mts')
const { landingPageAnalyticsConfig } = await import('./config.mts')
const { landingPageLimitsConfig } = await import('@services/my/landing-pages/limits')

const COLUMNS = [
  ['kind', 'varchar'],
  ['label', 'varchar'],
  ['day', 'date'],
  ['visits', 'bigint'],
  ['clicks', 'bigint'],
  ['unique_visitors', 'bigint'],
] as const

/** Builds an Athena result set: the header row repeats the column names, absent cells are null. */
function resultSet(rows: Array<Array<string | undefined>>) {
  return {
    ResultSet: {
      ResultSetMetadata: {
        ColumnInfo: COLUMNS.map(([Name, Type]) => ({ Name, Label: Name, Type })),
      },
      Rows: [
        { Data: COLUMNS.map(([Name]) => ({ VarCharValue: Name })) },
        ...rows.map(row => ({ Data: row.map(VarCharValue => ({ VarCharValue })) })),
      ],
    },
  }
}

describe('computeLandingPageAnalytics', () => {
  let landingPageId: string
  let itemId: string
  let restoreConfig: (() => void) | undefined

  beforeEach(async () => {
    restoreConfig = overrideDynamicConfigFieldsForTest(landingPageAnalyticsConfig, {
      athena_enabled: true,
    })
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', 'voucha-analytics-test')
    vi.stubEnv('ANALYTICS_ATHENA_CATALOG', 's3tablescatalog/test-bucket')
    const user = await createTestUserDirect()
    const page = await createTestLandingPage(user!.id, 'Athena analytics')
    landingPageId = page.landingPageId
    itemId = (await createTestLandingPageProfileLinkItem(user!.id, landingPageId)).landingPageItemId
  })

  afterEach(async () => {
    restoreConfig?.()
    vi.resetAllMocks()
    vi.unstubAllEnvs()
  })

  function configureAthena(rows: Array<Array<string | undefined>>) {
    aws.start.mockResolvedValue({ QueryExecutionId: 'q-1' })
    aws.getExecution.mockResolvedValue({ QueryExecution: { Status: { State: 'SUCCEEDED' } } })
    aws.getResults.mockResolvedValue(resultSet(rows))
  }

  it('returns null without calling Athena when it is not configured', async () => {
    vi.stubEnv('ANALYTICS_ATHENA_WORKGROUP', '')
    await expect(computeLandingPageAnalytics(landingPageId)).resolves.toBeNull()
    expect(aws.start).not.toHaveBeenCalled()
  })

  it('applies the configured UTM source cap to the Athena query', async ({ onTestFinished }) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(landingPageLimitsConfig, { utm_sources_listed: 7 }),
    )
    configureAthena([])

    await computeLandingPageAnalytics(landingPageId)

    expect(aws.start).toHaveBeenCalledWith(
      expect.objectContaining({
        QueryString: expect.stringContaining("(kind = 'utm' AND position_in_kind <= 7)"),
      }),
    )
  })

  it('shapes the combined rows, enriches item types from Postgres, and binds the page id twice', async () => {
    configureAthena([
      ['totals', undefined, undefined, '10', '4', '6'],
      ['daily', undefined, '2026-12-01', '7', '3', '5'],
      ['utm', 'direct', undefined, '7', '0', '0'],
      ['item', itemId, undefined, '0', '3', '0'],
      ['item', v7(), undefined, '0', '1', '0'],
    ])

    const result = await computeLandingPageAnalytics(landingPageId)

    expect(aws.start).toHaveBeenCalledWith(
      expect.objectContaining({
        QueryString: expect.stringContaining('FROM web_page_view'),
        WorkGroup: 'voucha-analytics-test',
        ExecutionParameters: [`'${landingPageId}'`, `'${landingPageId}'`],
      }),
    )
    expect(result).toMatchObject({
      total_visits: 10,
      total_clicks: 4,
      ctr: 0.4,
      unique_visitors: 6,
      daily_stats: [{ date: '2026-12-01', visits: 7, clicks: 3, unique_visitors: 5 }],
      utm_sources: [{ utm_source: 'direct', visits: 7 }],
    })
    expect(result?.item_clicks).toHaveLength(2)
    expect(result?.item_clicks[0]).toMatchObject({ item_id: itemId, click_count: 3 })
    expect(result?.item_clicks[0]?.item_type).not.toBe('unknown')
    expect(result?.item_clicks[1]?.item_type).toBe('unknown')
  })

  it('does not enrich a client-supplied item id from another page', async () => {
    configureAthena([['item', itemId, undefined, '0', '1', '0']])
    const result = await computeLandingPageAnalytics(v7())
    expect(result?.item_clicks).toEqual([{ item_id: itemId, item_type: 'unknown', click_count: 1 }])
  })

  it('caches the computed result with its computation time', async () => {
    configureAthena([['totals', undefined, undefined, '2', '1', '2']])

    const computed = await refreshLandingPageAnalytics(landingPageId)

    expect(computed?.total_visits).toBe(2)
    await expect(readCachedLandingPageAnalytics(landingPageId)).resolves.toEqual(computed)
  })

  it('skips Athena and the cache while the Athena flag is off', async () => {
    restoreConfig?.()
    restoreConfig = overrideDynamicConfigFieldsForTest(landingPageAnalyticsConfig, {
      athena_enabled: false,
    })
    configureAthena([['totals', undefined, undefined, '2', '1', '2']])

    await expect(refreshLandingPageAnalytics(landingPageId)).resolves.toBeNull()

    expect(aws.start).not.toHaveBeenCalled()
    await expect(readCachedLandingPageAnalytics(landingPageId)).resolves.toBeNull()
  })

  it('lets an Athena failure reject so the queue retries the job', async () => {
    configureAthena([])
    aws.getExecution.mockResolvedValue({
      QueryExecution: { Status: { State: 'FAILED', StateChangeReason: 'boom' } },
    })
    await expect(refreshLandingPageAnalytics(landingPageId)).rejects.toMatchObject({
      name: 'AthenaQueryError',
      state: 'FAILED',
      reason: 'boom',
    })
    await expect(readCachedLandingPageAnalytics(landingPageId)).resolves.toBeNull()
  })
})
