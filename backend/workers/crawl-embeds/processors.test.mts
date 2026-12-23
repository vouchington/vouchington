import { describe, expect, it, vi } from 'vitest'
import type { NamedQueueJob } from '@data-stores/valkey-glide-mq'
import type { CrawlEmbedsJobPayloads } from '@queues/crawl-embeds/types'
import * as crawlEmbedServices from '@services/crawl-embeds'
import { processCrawlEmbedsJob } from './processors.mts'

function job(
  name: string,
  data: Record<string, unknown> = {},
): NamedQueueJob<CrawlEmbedsJobPayloads> {
  return { name, data } as unknown as NamedQueueJob<CrawlEmbedsJobPayloads>
}

describe('processCrawlEmbedsJob', () => {
  it('routes backfill and crawl resolution jobs', async () => {
    const backfillSpy = vi
      .spyOn(crawlEmbedServices, 'backfillPendingCrawlEmbeds')
      .mockResolvedValueOnce({ enqueued: 0, hasMore: false })
    const resolveSpy = vi
      .spyOn(crawlEmbedServices, 'resolveCrawlOEmbed')
      .mockResolvedValueOnce('resolved')

    await processCrawlEmbedsJob(job('backfill_crawl_embeds'))
    await processCrawlEmbedsJob(job('resolve_crawl_oembed', { crawl_id: 'crawl-id' }))

    expect(backfillSpy).toHaveBeenCalledOnce()
    expect(resolveSpy).toHaveBeenCalledWith('crawl-id')
  })

  it('keeps the backfill job live, with its cursor, while crawls remain', async () => {
    const cursor = { sweepStartedAt: '2026-01-01T00:00:00.000Z', afterId: 'crawl-id' }
    vi.spyOn(crawlEmbedServices, 'backfillPendingCrawlEmbeds').mockImplementationOnce(
      async (saved, save) => {
        expect(saved).toEqual(cursor)
        await save!({ ...cursor, afterId: 'next-crawl-id' })
        return { enqueued: 1, hasMore: true }
      },
    )
    const updateData = vi.fn<VitestLooseMock>()
    const moveToDelayed = vi.fn<VitestLooseMock>()

    await processCrawlEmbedsJob(
      Object.assign(job('backfill_crawl_embeds', { cursor }), { updateData, moveToDelayed }),
    )

    expect(updateData).toHaveBeenCalledExactlyOnceWith({
      cursor: { ...cursor, afterId: 'next-crawl-id' },
    })
    expect(moveToDelayed).toHaveBeenCalledOnce()
  })

  it('rejects malformed and unknown jobs', async () => {
    await expect(processCrawlEmbedsJob(job('resolve_crawl_oembed'))).rejects.toThrow(
      'Resolve crawl oEmbed job .crawl_id is required',
    )
    await expect(processCrawlEmbedsJob(job('unknown'))).rejects.toThrow(
      'Crawl embeds job unknown not found',
    )
  })
})
