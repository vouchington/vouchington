import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { backgroundCpu } from '@queues/background-cpu/queues'
import { deactivateUserReferralLink } from '@services/user-referral-program-links/activate'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import {
  createReferralProgramFixture,
  createTestUser,
  insertTestRssFeedDirect,
  insertTestUrlDirect,
  insertTestUserReferralProgramLink,
} from '@voucha/test-helpers'
import { setTestCrawlRefreshState } from '@voucha/test-helpers/entities/crawl-refresh-state'
import {
  acquireTestHostnameSweepBucket,
  setTestHostnameCrawlSweep,
} from '@voucha/test-helpers/entities/hostname-crawl-sweeps'
import { dispatchCrawlHostnames } from './dispatch-crawl-hostnames.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async original => original())

describe('hostname sweep retry eligibility', () => {
  afterAll(() => backgroundCpu.close())

  it('does not wake a hostname for due failed URLs reserved for RSS and referral crawlers', async () => {
    const bucket = await acquireTestHostnameSweepBucket()
    onTestFinished(() => bucket.release())
    const user = await createTestUser()
    const hostname = `sweep-retry-eligibility-${randomUUID()}.localhost`
    const { referralProgramId } = await createReferralProgramFixture({
      createdById: user.id,
      hostname,
    })
    const url = (await insertTestUrlDirect(user.id, `https://${hostname}/ref/test`))!
    const hostnameId = url.hostname.id
    const { rss_feed_url_id: feedUrlId } = await insertTestRssFeedDirect({
      rssFeedUrl: `https://${hostname}/feed.xml`,
    })
    const linkId = await insertTestUserReferralProgramLink({
      userId: user.id,
      referralProgramId,
      urlId: url.id,
    })
    await updateUrlHostname(hostnameId, { is_crawlable: true })
    await setTestHostnameCrawlSweep(hostnameId, bucket.bucketDays, '2099-01-14T00:00:00.000Z')
    const failedState = {
      last_fetch_succeeded_at: null,
      last_fetch_failed_at: new Date('2099-01-01T00:00:00.000Z'),
    }
    await Promise.all([
      setTestCrawlRefreshState(feedUrlId, failedState),
      setTestCrawlRefreshState(url.id, failedState),
    ])

    const cursor = {
      sweepStartedAt: '2099-01-15T00:00:00.000Z',
      rangeLimit: 1,
      afterBucketDays: bucket.bucketDays - 1,
      bucketDays: bucket.bucketDays,
    }
    const jobs = () =>
      backgroundCpu.searchJobs({
        name: 'crawl.crawl_urls_per_hostname_dispatcher',
        data: { hostname_id: hostnameId },
      })

    expect(await dispatchCrawlHostnames(cursor, undefined, 1)).toEqual({ count: 0, hasMore: true })
    expect(await jobs()).toHaveLength(0)

    await deactivateUserReferralLink(user, linkId)
    expect(await dispatchCrawlHostnames(cursor, undefined, 1)).toEqual({ count: 1, hasMore: true })
    expect(await jobs()).toHaveLength(1)
  })
})
