import { createHmac, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { RSS_FEEDS_FETCH_JOB } from '@queues/background/enqueues/rss-feeds-jobs'
import { rssFeedWebsubConfig } from '@services/rss-feeds/websub/config'
import { logger } from '@ts-shared/utils/logger'
import { createRequest, nextTestRequestIp } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  ageTestWebsubRequest,
  createTestRequestedWebsubSubscription,
  createTestWebsubSubscription,
  getTestWebsubSubscription,
} from '@voucha/test-helpers/rss-feed-websub'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'

const DAY_MS = 24 * 60 * 60_000
const path = (id: string) => `/api/v1/websub/subscriptions/${id}`

function verification(topicUrl: string, overrides: Record<string, string> = {}) {
  return {
    'hub.mode': 'subscribe',
    'hub.topic': topicUrl,
    'hub.challenge': 'challenge-<b>1</b>',
    'hub.lease_seconds': String(3 * 24 * 60 * 60),
    ...overrides,
  }
}

function deliver(id: string, body: string, secret: string) {
  return createRequest()
    .post(path(id))
    .set('Content-Type', 'application/atom+xml')
    .set('X-Hub-Signature', `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`)
    .send(body)
}

const getFetchJobs = (rssFeedId: string) =>
  backgroundQueue.searchJobs({ name: RSS_FEEDS_FETCH_JOB.name, data: { rssFeedId } })

describe('/api/v1/websub/subscriptions/:id', () => {
  let restoreConfig: () => void

  beforeEach(() => {
    restoreConfig = overrideDynamicConfigFieldsForTest(rssFeedWebsubConfig, { is_enabled: true })
  })
  afterEach(() => restoreConfig())

  describe('GET', () => {
    it('echoes the challenge for a request we sent and renews before the lease ends', async () => {
      const { rssFeedId, id, topicUrl } = await createTestRequestedWebsubSubscription()
      const response = await createRequest()
        .get(path(id))
        .query(verification(topicUrl))
        .buffer(true)
        .expect(200)
        .expect('Content-Type', 'application/octet-stream')
        .expect('X-Content-Type-Options', 'nosniff')
      expect(Buffer.from(response.body).toString()).toBe('challenge-<b>1</b>')

      const row = (await getTestWebsubSubscription(rssFeedId))!
      expect(row).toMatchObject({ attempt_count: 0, last_error_message: null })
      const verifiedAt = row.verified_at!.getTime()
      expect(row.lease_expires_at!.getTime() - verifiedAt).toBe(3 * DAY_MS)
      expect(row.next_attempt_at.getTime() - verifiedAt).toBe(2 * DAY_MS)
    })

    it('schedules renewal 20 minutes into a 30-minute lease', async () => {
      const { rssFeedId, id, topicUrl } = await createTestRequestedWebsubSubscription()
      await createRequest()
        .get(path(id))
        .query(verification(topicUrl, { 'hub.lease_seconds': '1800' }))
        .expect(200)
      const row = (await getTestWebsubSubscription(rssFeedId))!
      expect(row.next_attempt_at.getTime() - row.verified_at!.getTime()).toBe(20 * 60_000)
      expect(row.next_attempt_at.getTime()).toBeLessThan(row.lease_expires_at!.getTime())
    })

    it('limits the lease a hub can set', async () => {
      const { rssFeedId, id, topicUrl } = await createTestRequestedWebsubSubscription()
      await createRequest()
        .get(path(id))
        .query(verification(topicUrl, { 'hub.lease_seconds': '9999999999' }))
        .expect(200)
      const row = (await getTestWebsubSubscription(rssFeedId))!
      expect(row.lease_expires_at!.getTime() - row.verified_at!.getTime()).toBe(30 * DAY_MS)
    })

    it('refuses a verification that matches no request of ours', async () => {
      const requested = await createTestRequestedWebsubSubscription()
      const unrequested = await createTestWebsubSubscription()
      const stale = await createTestRequestedWebsubSubscription()
      await ageTestWebsubRequest(stale.id)

      const attempts: [string, Record<string, string>][] = [
        [requested.id, verification('https://publisher.example/other')],
        [requested.id, verification(requested.topicUrl, { 'hub.mode': 'unsubscribe' })],
        [requested.id, verification(requested.topicUrl, { 'hub.challenge': '' })],
        [requested.id, verification(requested.topicUrl, { 'hub.challenge': 'a\u0000b' })],
        [unrequested.id, verification(unrequested.topicUrl)],
        [stale.id, verification(stale.topicUrl)],
        [randomUUID(), verification(requested.topicUrl)],
        ['not-a-uuid', verification(requested.topicUrl)],
      ]
      for (const [id, query] of attempts) {
        await createRequest().get(path(id)).query(query).expect(404)
      }
      for (const { rssFeedId } of [requested, unrequested, stale]) {
        expect((await getTestWebsubSubscription(rssFeedId))?.verified_at).toBeNull()
      }
    })

    it('records a denial and waits before it asks again', async () => {
      const { rssFeedId, id, topicUrl } = await createTestRequestedWebsubSubscription()
      await createRequest()
        .get(path(id))
        .query({ 'hub.mode': 'denied', 'hub.topic': topicUrl, 'hub.reason': 'unknown topic' })
        .expect(204)
      const row = (await getTestWebsubSubscription(rssFeedId))!
      expect(row.last_error_message).toContain('unknown topic')
      expect(row.next_attempt_at.getTime()).toBeGreaterThan(Date.now() + 6 * DAY_MS)
    })
  })

  describe('POST', () => {
    it('queues a fetch for a signed delivery and keeps none of its content', async () => {
      const { rssFeedId, id, secret } = await createTestRequestedWebsubSubscription()
      await deliver(id, '<feed>marker</feed>', secret).expect(202)
      const jobs = await getFetchJobs(rssFeedId)
      expect(jobs).toHaveLength(1)
      expect(jobs[0]!.data).toEqual({ rssFeedId, ttl: 10_000 })
    })

    it('acknowledges but ignores a delivery with a wrong or missing signature', async () => {
      const { rssFeedId, id } = await createTestRequestedWebsubSubscription()
      const warn = vi.spyOn(logger, 'warn')
      onTestFinished(() => warn.mockRestore())
      await deliver(id, '<feed/>', 'wrong secret').expect(202)
      const rejection = [
        'Rejected WebSub delivery signature',
        { event: 'websub_delivery_rejected', subscriptionId: id },
      ]
      expect(warn.mock.calls).toEqual([rejection])
      await createRequest()
        .post(path(id))
        .set('Content-Type', 'application/rss+xml')
        .send('<rss/>')
        .expect(202)
      expect(warn.mock.calls).toEqual([rejection, rejection])
      expect(await getFetchJobs(rssFeedId)).toHaveLength(0)
    })

    it('ignores signed deliveries while the feature is off', async () => {
      const { rssFeedId, id, secret } = await createTestRequestedWebsubSubscription()
      restoreConfig()
      await deliver(id, '<feed/>', secret).expect(202)
      expect(await getFetchJobs(rssFeedId)).toHaveLength(0)
    })

    it('tells the hub that an unknown subscription is gone', async () => {
      await deliver(randomUUID(), '<feed/>', 'secret').expect(410)
    })

    it('rejects a body over the limit', async () => {
      const { id, secret } = await createTestRequestedWebsubSubscription()
      await deliver(id, 'a'.repeat(2 * 1024 * 1024 + 1), secret).expect(413)
    })
  })

  it('limits callbacks per client address', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(rssFeedWebsubConfig, {
        callback_requests_per_ip_per_minute: 1,
      }),
    )
    const ip = nextTestRequestIp()
    const send = () => createRequest().post(path(randomUUID())).set('x-forwarded-for', ip)
    await send().expect(410)
    await send().expect(429).expect('Retry-After', '60')
  })
})
