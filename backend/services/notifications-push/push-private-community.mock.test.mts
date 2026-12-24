import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendWebPushNotification } from '@modules/web-push'
import {
  createTestUserDirect,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createCommunityLifecycleNotifications } from '@services/notifications'
import { upsertWebPushSubscription } from '@services/notifications/push-subscriptions'
import { deliverClaimedNotificationPushIntent } from './push-intent-delivery.mts'
import { claimNotificationPushIntent } from './push-intents.mts'

vi.mock<typeof import('@modules/web-push')>(import('@modules/web-push'), async importActual => {
  const actual = await importActual()
  return { ...actual, sendWebPushNotification: vi.fn<typeof actual.sendWebPushNotification>() }
})
vi.mock<typeof import('web-push')>(import('web-push'), async importActual => {
  const actual = await importActual()
  return { ...actual, setVapidDetails: vi.fn<typeof actual.setVapidDetails>() }
})

describe('push link to a private community', () => {
  beforeAll(() => {
    process.env.WEB_PUSH_PUBLIC_KEY = 'test-public-key'
    process.env.WEB_PUSH_PRIVATE_KEY = 'test-private-key'
    process.env.WEB_PUSH_SUBJECT = 'mailto:tests+push-private-community@voucha.ai'
  })

  beforeEach(() => {
    vi.mocked(sendWebPushNotification)
      .mockReset()
      .mockResolvedValue({ statusCode: 201, body: '', headers: {} })
  })

  it.each([
    { membership: 'a member', banned: false },
    { membership: 'a banned member', banned: true },
  ])('opens the community only without a ban: $membership', async ({ banned }) => {
    const owner = await createTestUserDirect()
    const recipient = await createTestUserDirect()
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
    await insertTestCommunityMember({ communityId: community.id, userId: recipient.id })
    if (banned)
      await insertTestCommunityBan({
        communityId: community.id,
        userId: recipient.id,
        bannedById: owner.id,
      })
    const [notification] = await createCommunityLifecycleNotifications(
      [
        {
          userId: recipient.id,
          communityId: community.id,
          kind: 'community_role_changed',
          eventKey: `push-private-community:${community.id}`,
          params: { from_role: 'member', to_role: 'moderator' },
        },
      ],
      {},
    )
    await upsertWebPushSubscription({
      userId: recipient.id,
      endpoint: 'https://push.example.com/private-community',
      p256dh: 'private-community-p256dh-secret',
      auth: 'private-community-auth-secret',
      expirationTimeMs: null,
      userAgent: 'vitest',
    })

    const intent = await claimNotificationPushIntent(
      { user_id: recipient.id, notification_id: notification!.notificationId },
      120,
    )
    await deliverClaimedNotificationPushIntent(intent!)

    const payload = vi.mocked(sendWebPushNotification).mock.calls[0]![1]
    expect(JSON.parse(payload)).toMatchObject({
      url: banned ? '/my/notifications' : `/communities/${encodeURIComponent(community.slug)}`,
    })
  })
})
