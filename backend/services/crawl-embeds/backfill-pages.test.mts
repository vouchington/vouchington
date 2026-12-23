import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { markTestCrawlEmbedsResolved } from '@voucha/test-helpers/entities/crawl-embeds'
import { insertTestCrawl } from '@voucha/test-helpers/entities/crawls'
import { createTestUrlWithHostname } from '@voucha/test-helpers/entities/urls'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { withTrackedPostgresCheckouts } from '@voucha/test-helpers/postgres-checkouts'
import { crawlEmbedsQueue } from '@queues/crawl-embeds/queues'
import type { CrawlEmbedBackfillCursor } from '@queues/crawl-embeds/types'
import { backfillPendingCrawlEmbeds } from './backfill.mts'
import { crawlEmbedsWorkConfig } from './work-limits.mts'

type BulkJobs = Parameters<typeof crawlEmbedsQueue.addBulk>[0]

const crawlIdsOf = (jobs: BulkJobs) => jobs.map(job => (job.data as { crawl_id: string }).crawl_id)

describe('crawl embed backfill pages', () => {
  let ids: string[]
  /** `ids[2]` and `ids[3]` have an invalid endpoint, so one whole page of two enqueues nothing. */
  let valid: string[]

  /** Five pending crawls in id order; the backfill is scoped to them. */
  async function insertPendingCrawls(): Promise<string[]> {
    const urlId = await createTestUrlWithHostname()
    const inserted: string[] = []
    for (const index of [0, 1, 2, 3, 4]) {
      const crawl = await insertTestCrawl({
        urlId,
        statusCode: 200,
        markdown: '',
        embedMetadata: { kind: 'article' },
        embedOEmbedUrl:
          index === 2 || index === 3 ? 'not-a-url' : 'https://api.example.test/oembed?url=article',
      })
      inserted.push(crawl.id)
    }
    return inserted
  }

  beforeAll(async () => {
    ids = await insertPendingCrawls()
    valid = [ids[0]!, ids[1]!, ids[4]!]
  })

  afterAll(() => crawlEmbedsQueue.close())

  async function backfill(
    options: {
      crawlIds?: string[]
      cursor?: CrawlEmbedBackfillCursor
      maxRows?: number
      beforeAdd?: (jobs: BulkJobs) => Promise<void> | void
      /** Records saved cursors, so a failed run's progress stays visible. */
      save?: (cursor: CrawlEmbedBackfillCursor) => Promise<void>
    } = {},
  ) {
    const addBulk = crawlEmbedsQueue.addBulk
    const spy = vi.spyOn(crawlEmbedsQueue, 'addBulk').mockImplementation((async (
      ...args: Parameters<typeof addBulk>
    ) => {
      await options.beforeAdd?.(args[0])
      return Reflect.apply(addBulk, crawlEmbedsQueue, args)
    }) as typeof addBulk)
    const save = vi.fn<(cursor: CrawlEmbedBackfillCursor) => Promise<void>>(
      options.save ?? (async () => {}),
    )
    const restore = overrideDynamicConfigFieldsForTest(crawlEmbedsWorkConfig, {
      backfill_batch_size: 2,
      backfill_max_rows_per_run: options.maxRows ?? 100,
    })
    try {
      const result = await backfillPendingCrawlEmbeds(options.cursor, save, {
        crawlIds: options.crawlIds ?? ids,
      })
      return {
        result,
        enqueued: spy.mock.calls.map(([jobs]) => crawlIdsOf(jobs)),
        saved: save.mock.calls.map(([cursor]) => cursor),
      }
    } finally {
      restore()
      spy.mockRestore()
    }
  }

  it('holds no connection while it enqueues or saves progress', async () => {
    expect(ids).toEqual(ids.toSorted())
    await withTrackedPostgresCheckouts(async checkouts => {
      const heldAtEnqueue = vi.fn<(held: number) => void>()
      const heldAtSave = vi.fn<(held: number) => void>()
      await backfill({
        beforeAdd: () => heldAtEnqueue(checkouts.held()),
        save: async () => heldAtSave(checkouts.held()),
      })
      expect(heldAtEnqueue.mock.calls).toEqual([[0], [0]])
      // The sweep marker, then one save per page, including the page with nothing to enqueue.
      expect(heldAtSave.mock.calls).toEqual([[0], [0], [0], [0]])
      expect(checkouts.total()).toBeGreaterThan(0)
    })
  })

  it('advances from the last row read when a page drops its invalid endpoints', async () => {
    const { result, enqueued, saved } = await backfill()
    expect(result).toEqual({ enqueued: 3, hasMore: false })
    expect(enqueued).toEqual([valid.slice(0, 2), valid.slice(2)])
    expect(saved.map(cursor => cursor.afterId)).toEqual([undefined, ids[1], ids[3], ids[4]])
  })

  it('reads every crawl once when enqueued crawls resolve between pages', async () => {
    const owned = await insertPendingCrawls()
    const { result, enqueued } = await backfill({
      crawlIds: owned,
      beforeAdd: jobs => markTestCrawlEmbedsResolved(crawlIdsOf(jobs)),
    })
    expect(result).toEqual({ enqueued: 3, hasMore: false })
    expect(enqueued.flat()).toEqual([owned[0], owned[1], owned[4]])
  })

  it.each([
    { maxRows: 3, hasMore: true },
    { maxRows: 4, hasMore: true },
    { maxRows: 5, hasMore: false },
  ])('reads $maxRows rows with hasMore $hasMore and resumes', async ({ maxRows, hasMore }) => {
    const first = await backfill({ maxRows })
    expect(first.result.hasMore).toBe(hasMore)
    expect(first.saved.at(-1)?.afterId).toBe(ids[maxRows - 1])
    const rest = await backfill({ cursor: first.saved.at(-1)! })
    expect([...first.enqueued.flat(), ...rest.enqueued.flat()]).toEqual(valid)
    expect(rest.result.hasMore).toBe(false)
  })

  it('does not move progress past a page whose enqueue failed', async () => {
    const failure = new Error('sentinel oEmbed enqueue failure')
    const save = vi.fn<(cursor: CrawlEmbedBackfillCursor) => Promise<void>>(async () => {})
    await expect(
      backfill({
        save,
        beforeAdd: jobs => {
          if (crawlIdsOf(jobs).includes(ids[4]!)) throw failure
        },
      }),
    ).rejects.toBe(failure)
    expect(save.mock.calls.map(([cursor]) => cursor.afterId)).toEqual([undefined, ids[1], ids[3]])
    const retried = await backfill({ cursor: save.mock.calls.at(-1)![0] })
    expect(retried.enqueued.flat()).toEqual([ids[4]])
  })

  it('leaves crawls created after the sweep started to a later sweep', async () => {
    const { result, enqueued } = await backfill({
      cursor: { sweepStartedAt: '2000-01-01T00:00:00.000Z' },
    })
    expect(result).toEqual({ enqueued: 0, hasMore: false })
    expect(enqueued).toEqual([])
  })
})
