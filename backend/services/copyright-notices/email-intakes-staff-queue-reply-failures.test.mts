import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import {
  readCopyrightEmailIntakeResponses,
  readCopyrightEmailIntakeReplyTiming,
} from '@voucha/test-helpers/data-stores/psql/copyright-email-intakes'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { failTestCopyrightDeliveryIntent } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { expireTestCopyrightDeliveryIntentClaim } from '@voucha/test-helpers/data-stores/psql/copyright-delivery-claims'
import {
  bounceTestCopyrightEmailIntakeReply,
  declineTestCopyrightEmailIntake,
} from '@voucha/test-helpers/services/copyright-notices/declined-email-intake'
import { markCopyrightDeliveryIntentSent, prepareCopyrightEmailDelivery } from './index.mts'
import { claimCopyrightDeliveryIntent } from './delivery-intents.mts'
import { replayFailedCopyrightEmailIntakeReplyIntent } from './delivery-intent-recovery.mts'
import { searchCopyrightStaffEmailIntakes } from './read-models-staff-email-intakes.mts'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'

describe('copyright email intake queue reply failures', () => {
  useCopyrightIntakeEnvironment()
  it('lists a declined intake whose reply failed or bounced with its reason and wait, and hides the rest', async () => {
    // Receipt time is deliberately distinct from native failure/bounce time.
    const anchor = new Date('2020-01-01T00:00:00.000Z').getTime()
    const at = (offset: number) => new Date(anchor + offset)
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const awaiting = await createParsedCopyrightEmailIntake(at(1))
    const foreign = await createParsedCopyrightEmailIntake(at(2))
    const pending = await declineTestCopyrightEmailIntake({ receivedAt: at(3) })
    const failed = await declineTestCopyrightEmailIntake({ receivedAt: at(4) })
    const sent = await declineTestCopyrightEmailIntake({ receivedAt: at(5) })
    const bounced = await declineTestCopyrightEmailIntake({ receivedAt: at(6) })
    const pendingReceipt = (await readCopyrightEmailIntakeResponses(pending.intakeId)).find(
      row => row.delivery_kind === 'email_intake_received',
    )!
    await failTestCopyrightDeliveryIntent(pendingReceipt.id)
    await prepareCopyrightEmailDelivery(failed.intentId)
    await expireTestCopyrightDeliveryIntentClaim(failed.intentId, 5)
    await expect(claimCopyrightDeliveryIntent(failed.intentId)).resolves.toBeNull()
    const { leaseToken } = await prepareCopyrightEmailDelivery(sent.intentId)
    await markCopyrightDeliveryIntentSent({
      intentId: sent.intentId,
      leaseToken,
      sesMessageId: `ses-sent-${crypto.randomUUID()}`,
    })
    await bounceTestCopyrightEmailIntakeReply(bounced.intentId)
    const failedTiming = await readCopyrightEmailIntakeReplyTiming(failed.intakeId, failed.intentId)
    const bouncedTiming = await readCopyrightEmailIntakeReplyTiming(
      bounced.intakeId,
      bounced.intentId,
    )
    const replyTimes = new Map([
      [failed.intakeId, { eventAt: failedTiming.failed_at, observedAt: failedTiming.observed_at }],
      [
        bounced.intakeId,
        { eventAt: bouncedTiming.bounced_at, observedAt: bouncedTiming.observed_at },
      ],
    ])
    const intakeIds = [
      awaiting.id,
      pending.intakeId,
      failed.intakeId,
      sent.intakeId,
      bounced.intakeId,
    ]

    const { intakes, hasNextPage } = await searchCopyrightStaffEmailIntakes(moderator, {
      limit: intakeIds.length,
      intakeIds,
    })

    expect(hasNextPage).toBe(false)
    expect(intakes.map(intake => [intake.id, intake.waiting_reason])).toEqual([
      [awaiting.id, 'awaiting_review'],
      [failed.intakeId, 'reply_failed'],
      [bounced.intakeId, 'reply_bounced'],
    ])
    expect(intakes.map(intake => intake.id)).not.toContain(pending.intakeId)
    expect(intakes.map(intake => intake.id)).not.toContain(sent.intakeId)
    expect(intakes.map(intake => intake.id)).not.toContain(foreign.id)
    // An unreviewed intake waits from its receipt; a failed reply waits from the failure itself.
    expect(intakes[0]!.waiting_since).toEqual(at(1))
    for (const intake of intakes.slice(1)) {
      const timing = replyTimes.get(intake.id)!
      expect(intake.waiting_since).toEqual(timing.eventAt)
      expect(intake.waiting_since.getTime()).toBeGreaterThan(intake.received_at.getTime())
      expect(intake.waiting_since.getTime()).toBeGreaterThan(anchor + 1_000_000)
      expect(intake.waiting_since.getTime()).toBeLessThanOrEqual(timing.observedAt.getTime())
    }
    await expect(
      replayFailedCopyrightEmailIntakeReplyIntent({
        intakeId: failed.intakeId,
        actorUserId: moderator.id,
      }),
    ).resolves.toBe(failed.intentId)
    const replayedQueue = await searchCopyrightStaffEmailIntakes(moderator, {
      limit: intakeIds.length,
      intakeIds,
    })
    expect(replayedQueue.intakes.map(intake => intake.id)).toEqual([awaiting.id, bounced.intakeId])
  })
})
