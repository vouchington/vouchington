import { randomUUID } from 'node:crypto'
import dns from 'node:dns'
import { rssWebsubPublisherConfig } from '@services/rss-xml/websub/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { MockAgent, withMockAgentDefaultFetchForTest } from '@voucha/test-helpers/provider-http'
import { UnrecoverableError, type Job } from 'glide-mq'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  RSS_FEEDS_DISPATCH_JOB,
  RSS_FEEDS_FETCH_JOB,
  RSS_FEEDS_JOBS,
  RSS_FEEDS_WEBSUB_PING_JOB,
  RSS_FEEDS_WEBSUB_REQUEST_JOB,
} from '@queues/background/enqueues/rss-feeds-jobs'
import { rssFeedsHandlers } from './workers.mts'

function handlerFor(name: string) {
  const handler = rssFeedsHandlers.find(candidate => candidate.job.name === name)
  if (!handler) throw new Error(`No rss-feeds handler for ${name}`)
  return handler
}

describe('rssFeedsHandlers', () => {
  it('registers one handler for every rss-feeds job', () => {
    expect(rssFeedsHandlers.map(handler => handler.job.name).toSorted()).toEqual(
      RSS_FEEDS_JOBS.map(job => job.name).toSorted(),
    )
  })

  it('skips a WebSub request for a subscription that no longer exists', async () => {
    await expect(
      handlerFor(RSS_FEEDS_WEBSUB_REQUEST_JOB.name).handle({
        data: { subscriptionId: randomUUID() },
      } as Job<never>),
    ).resolves.toEqual({ outcome: 'skipped' })
  })

  it.each([
    { status: 503, isFinal: false },
    { status: 404, isFinal: true },
  ])('a WebSub ping answered $status is given up: $isFinal', async ({ status, isFinal }) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(rssWebsubPublisherConfig, {
        is_enabled: true,
        hub_url: 'https://hub.example/publish',
      }),
    )
    const lookup = vi
      .spyOn(dns.promises, 'lookup')
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never)
    onTestFinished(() => lookup.mockRestore())
    const agent = new MockAgent()
    agent.disableNetConnect()
    onTestFinished(() => agent.close())
    agent
      .get('https://hub.example')
      .intercept({ path: '/publish', method: 'POST' })
      .reply(status, '')

    const error = await withMockAgentDefaultFetchForTest(agent, async () =>
      handlerFor(RSS_FEEDS_WEBSUB_PING_JOB.name).handle({ data: { scope: 'posts' } } as Job<never>),
    ).catch((err: unknown) => err)

    agent.assertNoPendingInterceptors()
    expect(error).toBeInstanceOf(Error)
    expect(error instanceof UnrecoverableError).toBe(isFinal)
  })

  it('rejects a dispatch job with an invalid remainingRawBudget', async () => {
    await expect(
      handlerFor(RSS_FEEDS_DISPATCH_JOB.name).handle({
        data: { remainingBudget: 10, remainingRawBudget: -1 },
      } as Job<never>),
    ).rejects.toThrow('RSS dispatcher remaining raw budget must be a nonnegative safe integer')
  })

  it('rejects a fetch job without a feed id', () => {
    expect(() => handlerFor(RSS_FEEDS_FETCH_JOB.name).handle({ data: {} } as Job<never>)).toThrow(
      'RSS feed job .rssFeedId is required',
    )
  })

  it.each([{ ttl: 60_000 }, {}])(
    'fetches a feed that no longer exists as empty (%j)',
    async ttl => {
      const rssFeedId = randomUUID()

      await expect(
        handlerFor(RSS_FEEDS_FETCH_JOB.name).handle({ data: { rssFeedId, ...ttl } } as Job<never>),
      ).resolves.toEqual({ rss_feed_id: rssFeedId, item_count: 0 })
    },
  )
})
