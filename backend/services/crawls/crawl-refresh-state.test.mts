import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createCrawler } from '@services/crawlers'
import { addUrl } from '@services/urls'
import { createTestUser, beginTransaction } from '@voucha/test-helpers'
import {
  readTestCrawlRefreshState,
  readTestUrlReconciliationRevision,
  setTestCrawlRefreshState,
} from '@voucha/test-helpers/entities/crawl-refresh-state'
import { createCrawl } from './create.mts'
import { getCrawlById } from './get.mts'
import { updateCrawl } from './update.mts'

async function createFixture() {
  const user = await createTestUser()
  const url = await addUrl(user.id, `https://example.com/crawl-refresh-${randomUUID()}`)
  if (!url) throw new Error('Expected public fixture URL')
  const crawler = await createCrawler(user, {
    hostname_id: url.hostname.id,
    crawler_type: 'fetch',
  })
  return { urlId: url.id, crawlerId: crawler.id }
}

async function createStrictlyNewerCrawl(urlId: string, crawlerId: string, afterMs: number) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const crawl = await createCrawl(urlId, crawlerId)
    if (crawl.created_at.getTime() > afterMs) return crawl
  }
  throw new Error('Expected a strictly newer crawl timestamp')
}

describe('crawl refresh state', () => {
  it('keeps URL reconciliation revisions unchanged when crawl markers advance', async () => {
    const { urlId, crawlerId } = await createFixture()
    const originalRevision = await readTestUrlReconciliationRevision(urlId)
    const crawl = await createCrawl(urlId, crawlerId)
    expect(await readTestUrlReconciliationRevision(urlId)).toBe(originalRevision)
    await updateCrawl(crawl.id, urlId, { completed_at: new Date() })
    const state = await readTestCrawlRefreshState(urlId)
    expect(state.last_fetch_succeeded_at).toBeInstanceOf(Date)
    expect(state.last_fetch_failed_at).toBeNull()
    expect(await readTestUrlReconciliationRevision(urlId)).toBe(originalRevision)
  })

  it('records a pending reservation in last_fetch_failed_at without recording success', async () => {
    const { urlId, crawlerId } = await createFixture()
    const crawl = await createCrawl(urlId, crawlerId)
    expect(crawl.completed_at).toBeNull()
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: crawl.created_at,
      last_fetch_succeeded_at: null,
    })
  })

  it.each([200, 204, 299, 304])(
    'records completed HTTP %i as success and clears own reservation',
    async status => {
      const { urlId, crawlerId } = await createFixture()
      const crawl = await createCrawl(urlId, crawlerId)
      const completedAt = new Date('2026-01-20T12:00:00Z')
      await updateCrawl(crawl.id, urlId, {
        completed_at: completedAt,
        response_status_code: status,
      })
      expect(await readTestCrawlRefreshState(urlId)).toEqual({
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: completedAt,
      })
    },
  )

  it('clears own reservation when completed_at equals created_at to the microsecond', async () => {
    const { urlId, crawlerId } = await createFixture()
    const crawl = await createCrawl(urlId, crawlerId)
    await updateCrawl(crawl.id, urlId, {
      completed_at: crawl.created_at,
      response_status_code: 200,
    })
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: crawl.created_at,
    })
  })

  it('clears own reservation on HTTP 429 without setting last_fetch_succeeded_at', async () => {
    const { urlId, crawlerId } = await createFixture()
    const crawl = await createCrawl(urlId, crawlerId)
    await updateCrawl(crawl.id, urlId, {
      completed_at: new Date(),
      response_status_code: 429,
      network_error: null,
    })
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: null,
    })
  })

  it('keeps the failure stamp on HTTP 429 when preserveFailureStampOnRateLimit is set', async () => {
    const { urlId, crawlerId } = await createFixture()
    const crawl = await createCrawl(urlId, crawlerId)
    const completedAt = new Date(crawl.created_at.getTime() + 5_000)
    await updateCrawl(crawl.id, urlId, {
      completed_at: completedAt,
      response_status_code: 429,
      network_error: null,
      preserveFailureStampOnRateLimit: true,
    })
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: completedAt,
      last_fetch_succeeded_at: null,
    })
  })

  it.each([
    { status: 200, completed: false, networkError: null, expectedStamp: 'reservation' as const },
    { status: 301, completed: true, networkError: null, expectedStamp: 'reservation' as const },
    { status: 302, completed: true, networkError: null, expectedStamp: 'reservation' as const },
    { status: 307, completed: true, networkError: null, expectedStamp: 'reservation' as const },
    { status: 308, completed: true, networkError: null, expectedStamp: 'reservation' as const },
    { status: 404, completed: true, networkError: null, expectedStamp: 'completed' as const },
    { status: 500, completed: true, networkError: null, expectedStamp: 'completed' as const },
    {
      status: 200,
      completed: true,
      networkError: 'timeout' as const,
      expectedStamp: 'completed' as const,
    },
    {
      status: 304,
      completed: true,
      networkError: 'dns' as const,
      expectedStamp: 'completed' as const,
    },
  ])(
    'does not record success for $status, completed=$completed, error=$networkError',
    async ({ status, completed, networkError, expectedStamp }) => {
      const { urlId, crawlerId } = await createFixture()
      const crawl = await createCrawl(urlId, crawlerId)
      const completedAt = new Date(crawl.created_at.getTime() + 5_000)
      await updateCrawl(crawl.id, urlId, {
        response_status_code: status,
        completed_at: completed ? completedAt : null,
        network_error: networkError,
      })
      const state = await readTestCrawlRefreshState(urlId)
      expect(state.last_fetch_succeeded_at).toBeNull()
      expect(state.last_fetch_failed_at).toEqual(
        expectedStamp === 'completed' ? completedAt : crawl.created_at,
      )
    },
  )

  it('uses persisted status and error across sparse completion updates', async () => {
    const { urlId, crawlerId } = await createFixture()
    const crawl = await createCrawl(urlId, crawlerId)
    const completedAt = new Date(crawl.created_at.getTime() + 5_000)
    await updateCrawl(crawl.id, urlId, { response_status_code: 304, network_error: 'timeout' })
    await updateCrawl(crawl.id, urlId, { completed_at: completedAt })
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: completedAt,
      last_fetch_succeeded_at: null,
    })
    await updateCrawl(crawl.id, urlId, { network_error: null })
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: completedAt,
    })
  })

  it('preserves newer reservations and newer completion timestamps under concurrent crawls', async () => {
    const { urlId, crawlerId } = await createFixture()
    const older = await createCrawl(urlId, crawlerId)
    const newer = await createStrictlyNewerCrawl(urlId, crawlerId, older.created_at.getTime())
    const olderCompletion = new Date('2026-01-19T12:00:00Z')
    await updateCrawl(older.id, urlId, { completed_at: olderCompletion })
    // Older completion must NOT clear newer's in-flight reservation.
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: newer.created_at,
      last_fetch_succeeded_at: olderCompletion,
    })
    const newerCompletion = new Date('2026-01-20T12:00:00Z')
    await updateCrawl(newer.id, urlId, { completed_at: newerCompletion })
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: newerCompletion,
    })
    const failed = await createCrawl(urlId, crawlerId)
    const failedAt = new Date(failed.created_at.getTime() + 5_000)
    await updateCrawl(failed.id, urlId, { completed_at: failedAt, response_status_code: 500 })
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: failedAt,
      last_fetch_succeeded_at: newerCompletion,
    })
  })

  it('does not regress a failure marker when an older reservation arrives later', async () => {
    const { urlId, crawlerId } = await createFixture()
    const laterFailure = new Date('2099-01-01T00:00:00Z')
    await setTestCrawlRefreshState(urlId, {
      last_fetch_failed_at: laterFailure,
      last_fetch_succeeded_at: null,
    })
    await createCrawl(urlId, crawlerId)
    expect((await readTestCrawlRefreshState(urlId)).last_fetch_failed_at).toEqual(laterFailure)
  })

  it('rolls back crawl creation and URL markers together', async () => {
    const { urlId, crawlerId } = await createFixture()
    let crawlId: string
    {
      await using transaction = await beginTransaction()
      const options = { query: transaction }
      const crawl = await createCrawl(urlId, crawlerId, {}, options)
      crawlId = crawl.id
      const completedAt = new Date('2026-01-20T12:00:00Z')
      await updateCrawl(crawl.id, urlId, { completed_at: completedAt }, options)
      expect(await readTestCrawlRefreshState(urlId, options)).toEqual({
        last_fetch_failed_at: null,
        last_fetch_succeeded_at: completedAt,
      })
    }
    expect(await getCrawlById(crawlId, urlId, { readOnly: false })).toBeNull()
    expect(await readTestCrawlRefreshState(urlId)).toEqual({
      last_fetch_failed_at: null,
      last_fetch_succeeded_at: null,
    })
  })
})
