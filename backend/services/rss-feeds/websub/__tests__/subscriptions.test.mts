import { describe, expect, it } from 'vitest'
import { disableTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds'
import {
  createTestRequestedWebsubSubscription,
  createTestWebsubSubscription,
  getTestWebsubSubscription,
} from '@voucha/test-helpers/rss-feed-websub'
import {
  claimWebsubSubscriptionRequest,
  getWebsubDeliveryTarget,
  syncWebsubSubscription,
} from '../subscriptions.mts'

const CHANGED = { hubUrl: 'https://other-hub.example/', topicUrl: 'https://publisher.example/new' }

describe('syncWebsubSubscription', () => {
  it('keeps the subscription while the feed advertises the same hub', async () => {
    const before = await createTestRequestedWebsubSubscription()
    await syncWebsubSubscription(before.rssFeedId, before, { isNotModified: false })
    expect(await getTestWebsubSubscription(before.rssFeedId)).toMatchObject({
      id: before.id,
      attempt_count: 1,
    })
  })

  it('replaces the id and secret when the hub changes, so the old callback stops working', async () => {
    const before = await createTestRequestedWebsubSubscription()
    await syncWebsubSubscription(before.rssFeedId, CHANGED, { isNotModified: false })
    const after = await getTestWebsubSubscription(before.rssFeedId)
    expect(after).toMatchObject({
      hub_url: CHANGED.hubUrl,
      topic_url: CHANGED.topicUrl,
      attempt_count: 0,
    })
    expect(await getWebsubDeliveryTarget(before.id)).toBeNull()
    const target = await getWebsubDeliveryTarget(after!.id)
    expect(target?.rssFeedId).toBe(before.rssFeedId)
    expect(target?.secret).not.toBe(before.secret)
  })

  it('removes the subscription when a full response stops advertising a hub', async () => {
    const { rssFeedId } = await createTestWebsubSubscription()
    await syncWebsubSubscription(rssFeedId, null, { isNotModified: false })
    expect(await getTestWebsubSubscription(rssFeedId)).toBeNull()
  })

  it('never changes or removes a subscription on a 304', async () => {
    const { rssFeedId, id } = await createTestWebsubSubscription()
    await syncWebsubSubscription(rssFeedId, null, { isNotModified: true })
    await syncWebsubSubscription(rssFeedId, CHANGED, { isNotModified: true })
    expect(await getTestWebsubSubscription(rssFeedId)).toMatchObject({ id })
  })

  it('drops the subscription with the disabled feed and does not create one for it', async () => {
    const { rssFeedId, id } = await createTestWebsubSubscription()
    await disableTestRssFeed(rssFeedId)
    expect(await getWebsubDeliveryTarget(id)).toBeNull()
    await syncWebsubSubscription(rssFeedId, CHANGED, { isNotModified: false })
    expect(await getTestWebsubSubscription(rssFeedId)).toBeNull()
  })
})

describe('claimWebsubSubscriptionRequest', () => {
  it('lets one of two concurrent jobs send the request', async () => {
    const { id } = await createTestWebsubSubscription()
    const claims = await Promise.all([
      claimWebsubSubscriptionRequest(id),
      claimWebsubSubscriptionRequest(id),
    ])
    expect(claims.filter(Boolean)).toHaveLength(1)
  })
})
