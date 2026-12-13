import { backgroundCpu } from '@queues/background-cpu/queues'
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  createTestPost,
  insertTestPostRelatedUrlBatch,
  insertTestUrlDirect,
  setTestRobotsTxtCache,
  updateUrlHostnameBlocked,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import { crawlDispatchConfig } from './work-limits.mts'
import { dispatchCrawlUrlsPerHostname } from './dispatch-per-hostname.mts'
import type { CrawlDispatchCursor } from '@queues/crawl-dispatch/types'
import { getMinUuidv7ForDate } from '@modules/utils'
import { dispatchTier1CrawlUrls, dispatchTier2CrawlUrls } from './dispatch-tier-urls.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

describe('bounded crawl URL dispatch', () => {
  afterAll(() => backgroundCpu.close())
  it.each([1, 2] as const)('resumes Tier %s past still-eligible queued URLs', async tier => {
    const owner = await createTestUser()
    const hostname = `bounded-tier-${randomUUID()}.example.com`
    const host = (await insertTestUrlDirect(owner.id, `https://${hostname}/base`))!.hostname
    await updateUrlHostname(host.id, { is_crawlable: true })
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    const post = await createTestPost({ user: owner })
    const time = new Date(Date.UTC(2020, 0, 1) + Math.floor(Math.random() * 30_000_000_000))
    const lowerId = getMinUuidv7ForDate(time)
    const ids = [1, 2, 3].map(index => lowerId.slice(0, -12) + String(index).padStart(12, '0'))
    await insertTestPostRelatedUrlBatch({
      postIds: ids.map(() => post.id),
      urlIds: ids,
      hostname,
      hostnameId: host.id,
      createdById: owner.id,
      votesScoreUp: tier === 1 ? 1 : 0,
    })
    overrideDynamicConfigFieldsForTest(crawlDispatchConfig, { batch_size: 1, max_rows_per_run: 1 })
    const cursor = { sweepStartedAt: new Date(time.getTime() + 1).toISOString(), afterId: lowerId }
    const dispatch = tier === 1 ? dispatchTier1CrawlUrls : dispatchTier2CrawlUrls
    const saveCursor = vi
      .fn<(cursor: CrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    expect(await dispatch(cursor, saveCursor)).toEqual({ count: 1, hasMore: true })
    const saved = saveCursor.mock.lastCall![0]
    expect(saved.afterId).toBe(ids[0])
    expect(saved).toBeDefined()
    expect(await dispatch(saved)).toEqual({ count: 1, hasMore: true })
    const saveHealthy = vi
      .fn<(cursor: CrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    expect(await dispatch({ ...saved, afterId: ids[1] }, saveHealthy)).toEqual({
      count: 1,
      hasMore: true,
    })
    expect(saveHealthy.mock.lastCall?.[0]).toMatchObject({
      sweepStartedAt: saved.sweepStartedAt,
      lane: 'failing',
    })
    expect(
      await dispatch({ sweepStartedAt: saved.sweepStartedAt, lane: 'failing', afterId: ids[2] }),
    ).toEqual({ count: 0, hasMore: false })
    for (const url_id of ids)
      expect(
        await backgroundCpu.searchJobs({ name: 'crawl.crawl_url', data: { url_id } }),
      ).toHaveLength(1)
  })

  it('advances past still-eligible rows and caps pass length when later inserts arrive ahead of the cursor', async () => {
    const owner = await createTestUser()
    const hostname = `bounded-crawl-${randomUUID()}.example.com`
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    const urls: NonNullable<Awaited<ReturnType<typeof insertTestUrlDirect>>>[] = []
    for (let index = 0; index < 3; index++) {
      urls.push((await insertTestUrlDirect(owner.id, `https://${hostname}/${index}`))!)
    }
    const hostnameId = urls[0]!.hostname.id
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    await updateUrlHostnameBlocked(hostnameId, false)
    overrideDynamicConfigFieldsForTest(crawlDispatchConfig, { batch_size: 1, max_rows_per_run: 1 })
    const saveCursor = vi
      .fn<(cursor: CrawlDispatchCursor) => Promise<void>>()
      .mockResolvedValue(undefined)
    expect(await dispatchCrawlUrlsPerHostname(hostnameId, undefined, saveCursor)).toEqual({
      count: 1,
      hasMore: true,
    })
    const cursor = saveCursor.mock.lastCall![0]
    expect(cursor.afterId).toBe(urls[0]!.id)
    const later = (await insertTestUrlDirect(owner.id, `https://${hostname}/later`))!
    expect(await dispatchCrawlUrlsPerHostname(hostnameId, cursor)).toEqual({
      count: 1,
      hasMore: true,
    })
    expect(
      await dispatchCrawlUrlsPerHostname(hostnameId, { ...cursor, afterId: urls[1]!.id }),
    ).toEqual({ count: 1, hasMore: true })
    expect(
      await dispatchCrawlUrlsPerHostname(hostnameId, { ...cursor, afterId: urls[2]!.id }),
    ).toEqual({ count: 1, hasMore: false })
    for (const url of [...urls, later]) {
      expect(
        await backgroundCpu.searchJobs({ name: 'crawl.crawl_url', data: { url_id: url.id } }),
      ).toHaveLength(1)
    }
  })

  it('keeps an explicit Tier 2 page when shared dispatch config is larger', async () => {
    const owner = await createTestUser()
    const hostname = `explicit-tier2-limit-${randomUUID()}.example.com`
    const host = (await insertTestUrlDirect(owner.id, `https://${hostname}/base`))!.hostname
    await updateUrlHostname(host.id, { is_crawlable: true })
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    const post = await createTestPost({ user: owner })
    const time = new Date(Date.UTC(2020, 0, 1) + Math.floor(Math.random() * 30_000_000_000))
    const lowerId = getMinUuidv7ForDate(time)
    const ids = [1, 2, 3].map(index => lowerId.slice(0, -12) + String(index).padStart(12, '0'))
    await insertTestPostRelatedUrlBatch({
      postIds: ids.map(() => post.id),
      urlIds: ids,
      hostname,
      hostnameId: host.id,
      createdById: owner.id,
      votesScoreUp: 0,
    })
    const restore = overrideDynamicConfigFieldsForTest(crawlDispatchConfig, {
      batch_size: 1000,
      max_rows_per_run: 20000,
    })
    try {
      const cursor = {
        sweepStartedAt: new Date(time.getTime() + 1).toISOString(),
        afterId: lowerId,
      }
      expect(await dispatchTier2CrawlUrls(cursor, undefined, { batchSize: 1, maxRows: 1 })).toEqual(
        { count: 1, hasMore: true },
      )
    } finally {
      restore()
    }
  })
})
