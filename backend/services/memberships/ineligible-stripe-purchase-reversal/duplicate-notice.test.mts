import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as notificationEnqueues from '@queues/notifications/enqueues'
import { memberships } from '@queues/memberships/queues'
import { createTestSku, createTestUser } from '@voucha/test-helpers'
import {
  readTestMembershipBindingId,
  readTestNotificationsForUser,
  softDeleteTestNoticeRecipient,
} from '@voucha/test-helpers/membership-notices'
import {
  recordTestStripeCollisionWork,
  setupStripeCollisionProducer,
} from '@voucha/test-helpers/stripe-collision-producer'
import { createMembership } from '../create.mts'
import { notifyMembershipDuplicateCancelled } from './duplicate-notice.mts'
import { processStripePurchaseCollisionWork } from './process-collision-work.mts'

describe('notifyMembershipDuplicateCancelled', () => {
  afterEach(() => vi.restoreAllMocks())

  it('keeps the inbox notice when the push cannot be queued', async () => {
    const user = await createTestUser()
    const sku = await createTestSku({ plan: 'pro' })
    await createMembership({
      userId: user.id,
      plan: 'pro',
      skuId: sku.id,
      stripeSubscriptionId: `sub_${randomUUID()}`,
    })
    const enqueue = vi
      .spyOn(notificationEnqueues, 'enqueueBulkDeliverNotificationPushIntents')
      .mockRejectedValueOnce(new Error('queue is unavailable'))

    await notifyMembershipDuplicateCancelled({
      bindingId: await readTestMembershipBindingId(user.id),
      lineageId: randomUUID(),
      keptPlan: 'pro',
    })

    expect(enqueue).toHaveBeenCalledOnce()
    await expect(readTestNotificationsForUser(user.id)).resolves.toEqual([
      {
        kind: 'membership_duplicate_cancelled',
        params: { plan: 'pro' },
        target_path: '/my/membership',
      },
    ])
  })

  it('tells a deleted account nothing', async () => {
    const user = await createTestUser()
    const sku = await createTestSku({ plan: 'pro' })
    await createMembership({
      userId: user.id,
      plan: 'pro',
      skuId: sku.id,
      stripeSubscriptionId: `sub_${randomUUID()}`,
    })
    const bindingId = await readTestMembershipBindingId(user.id)
    await softDeleteTestNoticeRecipient(user.id)
    const enqueue = vi.spyOn(notificationEnqueues, 'enqueueBulkDeliverNotificationPushIntents')

    await notifyMembershipDuplicateCancelled({
      bindingId,
      lineageId: randomUUID(),
      keptPlan: 'pro',
    })

    expect(enqueue).not.toHaveBeenCalled()
    await expect(readTestNotificationsForUser(user.id)).resolves.toEqual([])
  })

  it.each([
    ['an overlap that is not a second Checkout', false, undefined],
    ['an invoice left for staff review', true, { start: 1_740_000_000, end: 1_740_000_100 }],
  ] as const)('sends no notice for %s', async (_case, duplicateCheckout, ambiguousPeriod) => {
    const fixture = await setupStripeCollisionProducer('plus', !!ambiguousPeriod, {
      ambiguousPeriod,
    })
    const workId = await recordTestStripeCollisionWork(
      fixture,
      'direct',
      1_740_000_000,
      duplicateCheckout,
    )
    const jobId = `stripe-purchase-collision__${workId}`
    onTestFinished(async () => (await memberships.getJob(jobId))?.remove())
    await (await memberships.getJob(jobId))?.remove()

    await processStripePurchaseCollisionWork(workId)

    expect(fixture.createRefund).toHaveBeenCalledOnce()
    await expect(readTestNotificationsForUser(fixture.userId)).resolves.toEqual([])
  })
})
