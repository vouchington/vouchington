import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  acquireTestModerationTransparencyDateReservation,
  beginTransaction,
  createTestMembership,
  createTestSku,
  createTestUser,
} from '@voucha/test-helpers'
import {
  createTestMembershipHistoryMonth,
  insertMembershipSourceDuringRetirementForTest,
  insertTestRefundSourceBoundaryChange,
  releaseMembershipSourceForRebindForTest,
} from '@voucha/test-helpers/entities/membership-source-rebinding'
import { getMembershipRefundTargetByStripeSubscriptionId } from '../../../../services/memberships/refunds/source-lookup.mts'
import { recordMembershipChange } from '../../../../services/memberships/changes.mts'
import { recordMembershipRefundEvent } from '../../../../services/memberships/refunds/refund-event-receipt.mts'
import { getTestMembershipRefunds } from '@voucha/test-helpers/entities/membership-refund-event-state'
import { getMembershipHistory } from '../../../../services/memberships/history.mts'
import { cleanupHistories } from '../../../../services/data-retention/cleanup-histories.mts'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { cleanupPartitions } from '../monthly-partitions.mts'
import { getPartitionDropAgeRefusal } from '../partition-drop-guard.mts'

describe('membership audit partition retirement', () => {
  it('retires every month of a membership audit year at the same UTC fiscal boundary', () => {
    const membership = { table: 'membership_changes', partition: 'membership_changes__p_2019_01' }
    const policy = { minimumRetentionDays: null, minimumRetentionCalendarYears: 7 }
    const january = { ...membership, upperBound: new Date('2019-02-01T00:00:00.000Z') }
    const december = {
      ...membership,
      partition: 'membership_changes__p_2019_12',
      upperBound: new Date('2020-01-01T00:00:00.000Z'),
    }
    const boundary = new Date('2027-01-01T00:00:00.000Z')
    expect(getPartitionDropAgeRefusal(january, policy, new Date(boundary.getTime() - 1))).toBe(
      'inside-retention',
    )
    expect(getPartitionDropAgeRefusal(january, policy, boundary)).toBeNull()
    expect(getPartitionDropAgeRefusal(december, policy, boundary)).toBeNull()
    expect(
      getPartitionDropAgeRefusal(
        january,
        { ...policy, minimumRetentionCalendarYears: -1 },
        boundary,
      ),
    ).toBe('no-declared-retention')
  })

  it('drops after seven full UTC years and preserves refund attribution and live replay keys', async () => {
    const reservation = await acquireTestModerationTransparencyDateReservation()
    onTestFinished(() => reservation.release())
    const eventDate = reservation.now
    const year = eventDate.getUTCFullYear()
    const deadline = new Date(Date.UTC(year + 8, 0, 1))
    const user = await createTestUser()
    const applicationId = randomUUID()
    const sku = await createTestSku({ provider_application_id: applicationId })
    const subscriptionId = `sub_${randomUUID()}`
    const source = await createTestMembership({
      user_id: user.id,
      sku_id: sku.id,
      provider_application_id: applicationId,
      provider_environment: 'test',
      stripe_subscription_id: subscriptionId,
      binding_bound_at: new Date(eventDate.getTime() - 1),
    })
    const openSubscriptionId = `sub_${randomUUID()}`
    const openSource = await createTestMembership({
      user_id: user.id,
      sku_id: sku.id,
      provider_application_id: applicationId,
      provider_environment: 'test',
      stripe_subscription_id: openSubscriptionId,
      binding_bound_at: new Date(eventDate.getTime() - 1),
    })
    await createTestMembershipHistoryMonth(eventDate)
    const stripeEventId = `evt_${randomUUID()}`
    const change = await insertTestRefundSourceBoundaryChange({
      sourceId: source.membership_source_id,
      userId: user.id,
      at: eventDate,
      stripeEventId,
    })
    await insertTestRefundSourceBoundaryChange({
      sourceId: openSource.membership_source_id,
      userId: user.id,
      at: eventDate,
      stripeEventId: `evt_${randomUUID()}`,
    })
    await releaseMembershipSourceForRebindForTest(
      source.membership_source_id,
      new Date(eventDate.getTime() + 1),
    )
    const replay = () =>
      recordMembershipChange({
        membershipId: change.membershipId,
        userId: user.id,
        changeType: 'renewal',
        stripeEventId,
        ignoreDuplicateStripeEvent: true,
      })
    const retire = (referenceDate: Date) =>
      cleanupPartitions(referenceDate, {
        feedbackBatchSize: 1,
        target: { table: 'membership_changes', monthStart: eventDate },
      })
    await expect(replay()).resolves.toBe(false)
    await expect(retire(new Date(deadline.getTime() - 1))).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'inside-retention' }],
    })
    const hold = await insertPreservationHoldForTest(user.id, user.id)
    await expect(retire(deadline)).resolves.toMatchObject({
      outcomes: [{ outcome: 'refused', reason: 'legal-hold' }],
    })
    await releasePreservationHoldForTest(hold, user.id)
    {
      await using writer = await beginTransaction()
      await insertMembershipSourceDuringRetirementForTest(writer, user.id)
      await expect(retire(deadline)).resolves.toMatchObject({
        outcomes: [{ outcome: 'refused', reason: 'lock-contention' }],
      })
    }
    await expect(retire(deadline)).resolves.toMatchObject({ outcomes: [{ outcome: 'dropped' }] })
    expect((await getMembershipHistory(user.id)).results.map(row => row.id)).not.toContain(
      change.targetId,
    )
    await expect(
      getMembershipRefundTargetByStripeSubscriptionId(subscriptionId, 'test', eventDate, {
        applicationId,
      }),
    ).resolves.toEqual({
      membershipId: change.membershipId,
      userId: user.id,
      membershipSourceId: source.membership_source_id,
    })
    const stripeRefundId = `re_${randomUUID()}`
    await recordMembershipRefundEvent({
      membershipId: change.membershipId,
      membershipSourceId: source.membership_source_id,
      userId: user.id,
      stripeRefundId,
      stripeChargeId: `ch_${randomUUID()}`,
      stripePaymentIntentId: null,
      amount: { amount: 100, currency: 'usd' },
      stripeEventId: `evt_${randomUUID()}`,
      providerApplicationId: applicationId,
      providerEnvironment: 'test',
    })
    expect(await getTestMembershipRefunds(user.id)).toEqual([
      expect.objectContaining({
        membership_id: change.membershipId,
        stripe_refund_id: stripeRefundId,
      }),
    ])
    await expect(replay()).resolves.toBe(false)
    const result = await cleanupHistories({
      kinds: ['membership_change_replay_keys'],
      maxBatches: 1,
      now: deadline,
      lowerBoundDate: eventDate,
      upperBoundDate: new Date(eventDate.getTime() + 1),
    })
    expect(result.membership_change_replay_keys.changed).toBe(2)

    const insideWindow = await cleanupHistories({
      kinds: ['membership_refund_attributions'],
      maxBatches: 1,
      now: new Date(deadline.getTime() - 1),
      lowerBoundDate: eventDate,
      upperBoundDate: new Date(eventDate.getTime() + 1),
    })
    expect(insideWindow.membership_refund_attributions.changed).toBe(0)

    const attributionHold = await insertPreservationHoldForTest(user.id, user.id)
    const heldAttribution = await cleanupHistories({
      kinds: ['membership_refund_attributions'],
      maxBatches: 1,
      now: deadline,
      lowerBoundDate: eventDate,
      upperBoundDate: new Date(eventDate.getTime() + 1),
    })
    expect(heldAttribution.membership_refund_attributions.changed).toBe(0)
    await releasePreservationHoldForTest(attributionHold, user.id)

    const retiredAttribution = await cleanupHistories({
      kinds: ['membership_refund_attributions'],
      maxBatches: 1,
      now: deadline,
      lowerBoundDate: eventDate,
      upperBoundDate: new Date(eventDate.getTime() + 1),
    })
    expect(retiredAttribution.membership_refund_attributions.changed).toBe(1)
    await expect(
      getMembershipRefundTargetByStripeSubscriptionId(subscriptionId, 'test', eventDate, {
        applicationId,
      }),
    ).resolves.toBeNull()
    await expect(
      getMembershipRefundTargetByStripeSubscriptionId(openSubscriptionId, 'test', eventDate, {
        applicationId,
      }),
    ).resolves.toMatchObject({
      membershipSourceId: openSource.membership_source_id,
      userId: user.id,
    })
  })
})
