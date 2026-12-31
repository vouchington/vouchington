import { describe, expect, it } from 'vitest'
import { buildNotificationPushPayload } from './push-payload.mts'

describe('buildNotificationPushPayload', () => {
  it('fits an escaped manual send preview into one push record without splitting emoji', () => {
    const note = '😃"\\'.repeat(666)
    const endpoint = 'https://push.example.test/subscription'
    const payload = buildNotificationPushPayload(
      {
        id: crypto.randomUUID(),
        user_id: crypto.randomUUID(),
        unread_count: 1,
        unread_count_observed_at_us: 123,
        unread_count_capped: false,
        entity_type: 'post',
        title: 'Sent you a post',
        body: note,
        target_path: '/',
        target_entity: null,
        target_intent: null,
        community_slug: null,
      },
      { endpoint, id: crypto.randomUUID() },
    )
    const preview = JSON.parse(payload)
    expect(Buffer.byteLength(payload)).toBeLessThanOrEqual(3_993)
    expect(preview.web_push_endpoint).toBe(endpoint)
    expect(preview.body).toMatch(/^😃/u)
    expect(note.startsWith(preview.body)).toBe(true)
    expect(preview.body.isWellFormed()).toBe(true)
  })

  it('includes the exact endpoint and activation generation', () => {
    const endpoint = 'https://push.example.test/subscription'
    const subscriptionId = crypto.randomUUID()
    const userId = crypto.randomUUID()
    const payload = buildNotificationPushPayload(
      {
        id: crypto.randomUUID(),
        user_id: userId,
        unread_count: 99,
        unread_count_observed_at_us: 123,
        unread_count_capped: true,
        entity_type: 'follow',
        title: 'A notification',
        body: 'Body',
        target_path: '/',
        target_entity: null,
        target_intent: null,
        community_slug: null,
      },
      { endpoint, id: subscriptionId },
    )

    expect(JSON.parse(payload)).toMatchObject({
      user_id: userId,
      unread_count: 99,
      unread_count_observed_at_us: 123,
      unread_count_capped: true,
      web_push_endpoint: endpoint,
      web_push_subscription_id: subscriptionId,
    })
  })

  it('uses the neutral fallback URL for unsupported structured targets', () => {
    const userId = crypto.randomUUID()
    const payload = buildNotificationPushPayload(
      {
        id: crypto.randomUUID(),
        user_id: userId,
        unread_count: 99,
        unread_count_observed_at_us: 123,
        unread_count_capped: true,
        entity_type: 'follow',
        title: 'A notification',
        body: 'Body',
        target_path: '/ignored-by-structured-target',
        target_entity: { __entity_type: 'unrecognized', id: crypto.randomUUID() },
        target_intent: 'unrecognized_intent',
        community_slug: null,
      },
      { endpoint: 'https://push.example.test/subscription', id: crypto.randomUUID() },
    )

    expect(JSON.parse(payload)).toMatchObject({
      target_intent: 'unrecognized_intent',
      url: '/',
    })
  })

  it('routes application pushes to the review queue', () => {
    const payload = buildNotificationPushPayload(
      {
        id: crypto.randomUUID(),
        user_id: crypto.randomUUID(),
        unread_count: 1,
        unread_count_observed_at_us: 123,
        unread_count_capped: false,
        entity_type: 'community_application_received',
        title: 'Application',
        body: 'Review',
        target_path: null,
        target_entity: { __entity_type: 'community', id: crypto.randomUUID() },
        target_intent: null,
        community_slug: 'makers',
      },
      { endpoint: 'https://push.example.test/subscription', id: crypto.randomUUID() },
    )
    expect(JSON.parse(payload)).toMatchObject({
      target_intent: 'community_applications',
      url: '/communities/makers/settings/applications',
    })
  })

  it('opens the household page for household invitation targets', () => {
    const householdId = crypto.randomUUID()
    const userId = crypto.randomUUID()
    const payload = buildNotificationPushPayload(
      {
        id: crypto.randomUUID(),
        user_id: userId,
        unread_count: 99,
        unread_count_observed_at_us: 123,
        unread_count_capped: true,
        entity_type: 'household_invitation',
        title: 'Invitation',
        body: 'Body',
        target_path: null,
        target_entity: { __entity_type: 'household', id: householdId },
        target_intent: null,
        community_slug: null,
      },
      { endpoint: 'https://push.example.test/subscription', id: crypto.randomUUID() },
    )

    expect(JSON.parse(payload)).toMatchObject({
      target_intent: null,
      target_entity: { __entity_type: 'household', id: householdId },
      url: '/my/household',
    })
  })
})
