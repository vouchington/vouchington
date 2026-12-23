import { createECDH, randomBytes } from 'node:crypto'
import { createServer, type AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as webpush from 'web-push'
import {
  createTestUserDirect,
  getTestNotificationPushReceipt,
  getTestWebPushSubscription,
} from '@voucha/test-helpers'
import { createFollowNotification } from '@services/notifications/create-follow-notification'
import { upsertWebPushSubscription } from '@services/notifications/push-subscriptions'
import { deliverClaimedNotificationPushIntent } from './push-intent-delivery.mts'
import { claimNotificationPushIntent } from './push-intents.mts'

describe('notification push delivery to a blocked endpoint', () => {
  beforeEach(() => {
    const vapidKeys = webpush.generateVAPIDKeys()
    vi.stubEnv('WEB_PUSH_PUBLIC_KEY', vapidKeys.publicKey)
    vi.stubEnv('WEB_PUSH_PRIVATE_KEY', vapidKeys.privateKey)
    vi.stubEnv('WEB_PUSH_SUBJECT', 'mailto:tests+push-egress@voucha.ai')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  // The service stores any endpoint: registration rejects this one, and DNS can turn a registered
  // hostname into the same thing later.
  it('never connects, ends the intent, and keeps the subscription', async () => {
    const onConnection = vi.fn<() => void>()
    const server = createServer(socket => {
      onConnection()
      socket.destroy()
    })
    await new Promise<void>(resolve => {
      server.listen(0, '127.0.0.1', () => resolve())
    })
    onTestFinished(() => {
      server.close()
    })
    const { port } = server.address() as AddressInfo

    const recipient = await createTestUserDirect()
    const follower = await createTestUserDirect()
    const [notification] = await createFollowNotification(
      recipient.id,
      follower.id,
      follower.username,
    )
    const ecdh = createECDH('prime256v1')
    ecdh.generateKeys()
    const subscription = await upsertWebPushSubscription({
      userId: recipient.id,
      endpoint: `https://127.0.0.1:${port}/${crypto.randomUUID()}`,
      p256dh: ecdh.getPublicKey('base64url'),
      auth: randomBytes(16).toString('base64url'),
      expirationTimeMs: null,
      userAgent: 'vitest',
    })
    const intent = await claimNotificationPushIntent(
      { user_id: recipient.id, notification_id: notification!.id },
      120,
    )

    await expect(deliverClaimedNotificationPushIntent(intent!)).resolves.toEqual({
      delivered: 0,
      suppressed: false,
    })
    expect(onConnection).not.toHaveBeenCalled()
    await expect(
      getTestNotificationPushReceipt(recipient.id, notification!.id, subscription.id),
    ).resolves.toMatchObject({ status: 'permanently_failed' })
    await expect(getTestWebPushSubscription(recipient.id, subscription.id)).resolves.toMatchObject({
      deleted_at: null,
    })
  })
})
