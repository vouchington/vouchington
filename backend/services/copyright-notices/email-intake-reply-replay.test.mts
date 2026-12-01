import { readTestCopyrightDeliveryAttempts } from '@voucha/test-helpers/copyright-attempt-history'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { positionCopyrightOperationalCursor } from '@voucha/test-helpers/copyright-operational-retention'
import {
  commitCopyrightEmailReceiptErasureMarker,
  readCopyrightIntakeRetentionState,
} from '@voucha/test-helpers/copyright-email-retention-state'
import { sweepCopyrightUnlinkedEmailUntilCommitted } from '@voucha/test-helpers/copyright-unlinked-email-retention-ticks'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { expireTestCopyrightDeliveryIntentClaim } from '@voucha/test-helpers/data-stores/psql/copyright-delivery-claims'
import {
  makeTestCopyrightDeliverySourceUnavailable,
  readTestCopyrightDeliveryIntentReplayEvents,
  readTestCopyrightDeliveryIntentReplayFacts,
} from '@voucha/test-helpers/data-stores/psql/copyright-email-intake-reply-replays'
import {
  countCopyrightStaffQueueKeysWithoutNotice,
  failTestCopyrightDeliveryIntent,
} from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import {
  bounceTestCopyrightEmailIntakeReply,
  declineTestCopyrightEmailIntake,
} from '@voucha/test-helpers/services/copyright-notices/declined-email-intake'
import { markCopyrightDeliveryIntentSent, prepareCopyrightEmailDelivery } from './index.mts'
import { replayFailedCopyrightEmailIntakeReply } from './email-intake-reply-replay.mts'
import { claimCopyrightDeliveryIntent } from './delivery-intents.mts'
import { searchRecoverableCopyrightDeliveryIntentIds } from './delivery-intent-recovery.mts'

async function createStaff(role = 'moderator') {
  const user = await createTestUser()
  return { ...user, roles: [role] } as typeof user
}

async function declineWithFailedReply() {
  const declined = await declineTestCopyrightEmailIntake()
  await failTestCopyrightDeliveryIntent(declined.intentId)
  return declined
}

describe('unlinked source erasure during reply replay', () => {
  useCopyrightOperationalCursorReservation()
  useCopyrightEvidenceBucket()
  it('finishes source erasure after a replay resets the reply across the erasure marker', async () => {
    const { intakeId, intentId } = await declineWithFailedReply()
    const currentUser = await createStaff()
    const restore = afterPostgresTransactionQueryForTest(
      '/* replayFailedCopyrightDeliveryIntent */',
      values => values.includes(intakeId),
      () => commitCopyrightEmailReceiptErasureMarker(intakeId),
    )
    try {
      await expect(replayFailedCopyrightEmailIntakeReply({ currentUser, intakeId })).resolves.toBe(
        intentId,
      )
    } finally {
      restore()
    }
    const pending = await readTestCopyrightDeliveryIntentReplayFacts(intentId)
    expect(pending.state).toBe('pending')
    await positionCopyrightOperationalCursor('unlinked_email_intakes', intakeId)
    await sweepCopyrightUnlinkedEmailUntilCommitted(intakeId, {
      now: new Date(Date.now() + 91 * 86_400_000),
      retentionDays: 90,
      childLimit: 20,
      maxTicks: 6,
    })
    await expect(readCopyrightIntakeRetentionState(intakeId)).resolves.toMatchObject({
      intakeExists: false,
      receiptExists: true,
    })
    await expect(readTestCopyrightDeliveryIntentReplayFacts(intentId)).resolves.toEqual({
      ...pending,
      state: 'failed',
      intake_source_retired_at: expect.any(Date),
    })
  })
})

describe('replaying the failed reply to a declined email intake', () => {
  it.each(['erased receipt', 'cleared pointer'] as const)(
    'hides a pending delivery with a %s from recovery and claiming',
    async cause => {
      const declined = await declineTestCopyrightEmailIntake()
      const search = () =>
        searchRecoverableCopyrightDeliveryIntentIds({
          channel: 'email',
          ids: [declined.intentId],
        })
      expect((await search()).results).toEqual([declined.intentId])
      const pending = await readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)

      await makeTestCopyrightDeliverySourceUnavailable(declined.intakeId, cause)

      expect((await search()).results).toEqual([])
      await expect(claimCopyrightDeliveryIntent(declined.intentId)).resolves.toBeNull()
      await expect(readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)).resolves.toEqual(
        pending,
      )
    },
  )

  it.each([
    ['erased receipt', 1],
    ['erased receipt', 5],
    ['cleared pointer', 1],
    ['cleared pointer', 5],
  ] as const)(
    'leaves an expired claim with a %s and %i attempts unchanged',
    async (cause, attempts) => {
      const declined = await declineTestCopyrightEmailIntake()
      const search = () =>
        searchRecoverableCopyrightDeliveryIntentIds({
          channel: 'email',
          ids: [declined.intentId],
        })
      await claimCopyrightDeliveryIntent(declined.intentId)
      await expireTestCopyrightDeliveryIntentClaim(declined.intentId, attempts)
      expect((await search()).results).toEqual([declined.intentId])
      const claimed = await readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)
      expect(claimed).toMatchObject({ state: 'claimed', attempt_count: attempts, failed_at: null })

      await makeTestCopyrightDeliverySourceUnavailable(declined.intakeId, cause)

      expect((await search()).results).toEqual([])
      await expect(claimCopyrightDeliveryIntent(declined.intentId)).resolves.toBeNull()
      await expect(readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)).resolves.toEqual(
        claimed,
      )
    },
  )

  it.each(['erased receipt', 'cleared pointer'] as const)(
    'keeps the failed delivery when a %s prevents staff replay',
    async cause => {
      const declined = await declineWithFailedReply()
      const staff = await createStaff()
      const failed = await readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)
      await makeTestCopyrightDeliverySourceUnavailable(declined.intakeId, cause)

      await expect(
        replayFailedCopyrightEmailIntakeReply({ currentUser: staff, intakeId: declined.intakeId }),
      ).resolves.toBeNull()
      await expect(readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)).resolves.toEqual(
        failed,
      )
      await expect(readTestCopyrightDeliveryIntentReplayEvents(declined.intentId)).resolves.toEqual(
        [],
      )
    },
  )

  it('resets it once, resends the exact stored text, and audits the staff actor', async () => {
    const declined = await declineTestCopyrightEmailIntake()
    const firstSend = await prepareCopyrightEmailDelivery(declined.intentId)
    await failTestCopyrightDeliveryIntent(declined.intentId)
    const failed = await readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)
    const staff = await createStaff()

    await expect(
      replayFailedCopyrightEmailIntakeReply({ currentUser: staff, intakeId: declined.intakeId }),
    ).resolves.toBe(declined.intentId)

    const replayed = await readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)
    expect(failed).toMatchObject({ state: 'failed', attempt_count: 5 })
    expect(replayed).toMatchObject({
      state: 'pending',
      attempt_count: 0,
      failed_at: null,
      body_ciphertext: failed.body_ciphertext,
    })
    await expect(readTestCopyrightDeliveryIntentReplayEvents(declined.intentId)).resolves.toEqual([
      {
        copyright_notice_id: null,
        change_type: 'delivery_intent_replayed',
        changed_by_id: staff.id,
      },
    ])
    const resend = await prepareCopyrightEmailDelivery(declined.intentId)
    expect(await readTestCopyrightDeliveryAttempts(declined.intentId)).toEqual([
      { attempt_number: 1, generation: '1', sent: false, failed: true, abandoned: false },
      { attempt_number: 2, generation: '2', sent: false, failed: false, abandoned: false },
    ])
    expect(resend).toMatchObject({
      text: firstSend.text,
      subject: firstSend.subject,
      recipientEmail: firstSend.recipientEmail,
    })
    // It is back to pending, so a second replay finds nothing failed and records nothing more.
    await expect(
      replayFailedCopyrightEmailIntakeReply({ currentUser: staff, intakeId: declined.intakeId }),
    ).resolves.toBeNull()
    await expect(
      readTestCopyrightDeliveryIntentReplayEvents(declined.intentId),
    ).resolves.toHaveLength(1)
  })

  it('leaves a reply that is pending, sent, or bounced untouched and unaudited', async () => {
    const pending = await declineTestCopyrightEmailIntake()
    const sent = await declineTestCopyrightEmailIntake()
    const { leaseToken } = await prepareCopyrightEmailDelivery(sent.intentId)
    await markCopyrightDeliveryIntentSent({
      intentId: sent.intentId,
      leaseToken,
      sesMessageId: `ses-sent-${crypto.randomUUID()}`,
    })
    const bounced = await declineTestCopyrightEmailIntake()
    await bounceTestCopyrightEmailIntakeReply(bounced.intentId)
    const staff = await createStaff()

    for (const [declined, state] of [
      [pending, 'pending'],
      [sent, 'sent'],
      [bounced, 'bounced'],
    ] as const) {
      const before = await readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)
      await expect(
        replayFailedCopyrightEmailIntakeReply({ currentUser: staff, intakeId: declined.intakeId }),
      ).resolves.toBeNull()
      await expect(readTestCopyrightDeliveryIntentReplayFacts(declined.intentId)).resolves.toEqual(
        before,
      )
      expect(before.state).toBe(state)
      await expect(readTestCopyrightDeliveryIntentReplayEvents(declined.intentId)).resolves.toEqual(
        [],
      )
    }
  })

  it('resets and audits exactly once when two staff replay the same failed reply together', async () => {
    const declined = await declineWithFailedReply()
    const [first, second] = await Promise.all([createStaff(), createStaff('administrator')])

    const outcomes = await Promise.all([
      replayFailedCopyrightEmailIntakeReply({ currentUser: first, intakeId: declined.intakeId }),
      replayFailedCopyrightEmailIntakeReply({ currentUser: second, intakeId: declined.intakeId }),
    ])

    expect(outcomes.filter(Boolean)).toEqual([declined.intentId])
    const events = await readTestCopyrightDeliveryIntentReplayEvents(declined.intentId)
    expect(events).toHaveLength(1)
    expect([first.id, second.id]).toContain(events[0]!.changed_by_id)
    await expect(
      readTestCopyrightDeliveryIntentReplayFacts(declined.intentId),
    ).resolves.toMatchObject({ state: 'pending', attempt_count: 0 })
  })

  it('retries a reply that failed again, because the guard is the failed state and not a count', async () => {
    const declined = await declineWithFailedReply()
    const staff = await createStaff()
    const replay = () =>
      replayFailedCopyrightEmailIntakeReply({ currentUser: staff, intakeId: declined.intakeId })

    await expect(replay()).resolves.toBe(declined.intentId)
    await failTestCopyrightDeliveryIntent(declined.intentId)
    await expect(replay()).resolves.toBe(declined.intentId)

    await expect(
      readTestCopyrightDeliveryIntentReplayEvents(declined.intentId),
    ).resolves.toHaveLength(2)
  })

  it('refuses a user who cannot review copyright notices and changes nothing', async () => {
    const declined = await declineWithFailedReply()
    const member = await createTestUser()

    await expect(
      replayFailedCopyrightEmailIntakeReply({ currentUser: member, intakeId: declined.intakeId }),
    ).rejects.toMatchObject({ status: 403 })

    await expect(
      readTestCopyrightDeliveryIntentReplayFacts(declined.intentId),
    ).resolves.toMatchObject({ state: 'failed' })
    await expect(readTestCopyrightDeliveryIntentReplayEvents(declined.intentId)).resolves.toEqual(
      [],
    )
  })

  it('never creates a case or a staff queue key', async () => {
    const declined = await declineWithFailedReply()
    const staff = await createStaff()
    const before = await countCopyrightStaffQueueKeysWithoutNotice()

    await replayFailedCopyrightEmailIntakeReply({ currentUser: staff, intakeId: declined.intakeId })

    expect(before).toBe(0)
    await expect(countCopyrightStaffQueueKeysWithoutNotice()).resolves.toBe(0)
  })

  it('finds nothing to replay for an unknown intake', async () => {
    await expect(
      replayFailedCopyrightEmailIntakeReply({
        currentUser: await createStaff(),
        intakeId: crypto.randomUUID(),
      }),
    ).resolves.toBeNull()
  })
})
