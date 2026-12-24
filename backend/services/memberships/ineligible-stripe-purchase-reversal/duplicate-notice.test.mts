import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as notificationEnqueues from '@queues/notifications/enqueues'
import { createTestSku, createTestUser } from '@voucha/test-helpers'
import {
  readTestMembershipBindingId,
  readTestNotificationsForUser,
} from '@voucha/test-helpers/membership-notices'
import { createMembership } from '../create.mts'
import { notifyMembershipDuplicateCancelled } from './duplicate-notice.mts'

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
})
