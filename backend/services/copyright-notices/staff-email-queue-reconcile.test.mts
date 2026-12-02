import {
  deleteCopyrightStaffEmailQueueRowsForTest,
  failCopyrightStaffEmailQueueInformationReplyForTest,
  readCopyrightStaffEmailQueueRowsForTest as readQueueRows,
  resetCopyrightStaffEmailQueueRowToOldReleaseForTest,
  setCopyrightDeliveryAttemptsForTest,
  staleCopyrightStaffEmailQueueRowForTest,
} from '@voucha/test-helpers/copyright-staff-email-queue-projection'
import { createTestUser } from '@voucha/test-helpers'
import { createParsedCopyrightEmailIntake } from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { readTestOwnedCopyrightSweepIds } from '@voucha/test-helpers/services/copyright-notices/sweep-ids'
import { describe, expect, it } from 'vitest'
import {
  markCopyrightDeliveryIntentBouncedBySesMessageId,
  markCopyrightDeliveryIntentFailed,
  markCopyrightDeliveryIntentSent,
} from './delivery-intents.mts'
import { prepareCopyrightEmailDelivery } from './delivery-transport.mts'
import { rejectCopyrightEmailIntake } from './email-rejection.mts'
import {
  reconcileCopyrightStaffEmailQueueStates,
  searchCopyrightStaffEmailQueueIntakeIds,
} from './staff-email-queue-reconcile.mts'

describe('copyright staff email queue reconcile', () => {
  it('pages live intakes whether or not they have a projection row', async () => {
    const intake = await createParsedCopyrightEmailIntake()
    await deleteCopyrightStaffEmailQueueRowsForTest([intake.id])

    await expect(
      readTestOwnedCopyrightSweepIds(searchCopyrightStaffEmailQueueIntakeIds, intake.id),
    ).resolves.toEqual([intake.id])
  })

  it('inserts missing rows, repairs stale rows, and changes nothing on a second run', async () => {
    const missing = await createParsedCopyrightEmailIntake()
    const stale = await createParsedCopyrightEmailIntake()
    const current = await createParsedCopyrightEmailIntake()
    const ids = [missing.id, stale.id, current.id].toSorted()
    const expected = await readQueueRows(ids)
    expect(expected.map(row => row.is_awaiting_review)).toEqual([true, true, true])

    // Old code never maintains the projection: one row is absent, one keeps a stale review bit
    // and lacks its failed-reply bit.
    await deleteCopyrightStaffEmailQueueRowsForTest([missing.id])
    await staleCopyrightStaffEmailQueueRowForTest(stale.id)
    const before = await readQueueRows([current.id])

    await expect(reconcileCopyrightStaffEmailQueueStates(ids)).resolves.toBe(2)

    const repaired = await readQueueRows(ids)
    expect(repaired.map(({ xmin: _xmin, ...row }) => row)).toEqual(
      expected.map(({ xmin: _xmin, ...row }) => row),
    )
    // The row that already matched was not rewritten.
    expect(repaired.find(row => row.id === current.id)?.xmin).toBe(before[0]!.xmin)

    await expect(reconcileCopyrightStaffEmailQueueStates(ids)).resolves.toBe(0)
    await expect(readQueueRows(ids)).resolves.toEqual(repaired)
  })

  it('repairs a row whose only stale fact is the failed information reply', async () => {
    const intake = await createParsedCopyrightEmailIntake()
    const [expected] = await readQueueRows([intake.id])
    await failCopyrightStaffEmailQueueInformationReplyForTest(intake.id)

    await expect(reconcileCopyrightStaffEmailQueueStates([intake.id])).resolves.toBe(1)

    const [repaired] = await readQueueRows([intake.id])
    expect(repaired?.has_failed_information_reply).toBe(false)
    expect({ ...repaired, xmin: undefined }).toEqual({ ...expected, xmin: undefined })
  })

  it('does nothing for an empty page', async () => {
    await expect(reconcileCopyrightStaffEmailQueueStates([])).resolves.toBe(0)
  })

  describe('against rows the service writers produced', () => {
    const replyKinds = [
      { kind: 'rejected', column: 'has_failed_rejection_reply' },
      { kind: 'needs_information', column: 'has_failed_information_reply' },
    ] as const

    async function reviewWithReply(responseKind: 'rejected' | 'needs_information') {
      const intake = await createParsedCopyrightEmailIntake()
      const moderator = await createTestUser()
      const decision = await rejectCopyrightEmailIntake({
        currentUser: { ...moderator, roles: ['moderator'] } as typeof moderator,
        intakeId: intake.id,
        recommendationId: null,
        manualFallbackReason: 'The extraction agent was unavailable.',
        rationale: 'The message is not a complete copyright notice.',
        responseKind,
        responseMessage: responseKind === 'rejected' ? null : 'Please identify the work.',
      })
      return { intakeId: intake.id, responseId: decision.responseId! }
    }

    /** Resets the writers' row to what an old release leaves and expects the function to restore it. */
    async function expectReconcileToRestoreWrittenRow(intakeId: string) {
      const [written] = await readQueueRows([intakeId])
      await resetCopyrightStaffEmailQueueRowToOldReleaseForTest(intakeId)

      await expect(reconcileCopyrightStaffEmailQueueStates([intakeId])).resolves.toBe(1)

      const [restored] = await readQueueRows([intakeId])
      expect({ ...restored, xmin: undefined }).toEqual({ ...written, xmin: undefined })
      return written!
    }

    it('restores a reviewed intake that old code left awaiting review', async () => {
      const { intakeId } = await reviewWithReply('rejected')
      const [reviewed] = await readQueueRows([intakeId])
      expect(reviewed?.is_awaiting_review).toBe(false)

      await expectReconcileToRestoreWrittenRow(intakeId)
    })

    it.each(replyKinds)('restores a failed $kind reply bit', async ({ kind, column }) => {
      const { intakeId, responseId } = await reviewWithReply(kind)
      await setCopyrightDeliveryAttemptsForTest(responseId, 4)
      const delivery = await prepareCopyrightEmailDelivery(responseId)
      await expect(
        markCopyrightDeliveryIntentFailed({
          intentId: responseId,
          leaseToken: delivery.leaseToken,
          error: 'SES rejected the message',
        }),
      ).resolves.toBe(true)

      const written = await expectReconcileToRestoreWrittenRow(intakeId)
      expect(written[column]).toBe(true)
    })

    it.each(replyKinds)('restores a bounced $kind reply bit', async ({ kind, column }) => {
      const { intakeId, responseId } = await reviewWithReply(kind)
      const delivery = await prepareCopyrightEmailDelivery(responseId)
      const sesMessageId = `ses-${crypto.randomUUID()}`
      await expect(
        markCopyrightDeliveryIntentSent({
          intentId: responseId,
          leaseToken: delivery.leaseToken,
          sesMessageId,
        }),
      ).resolves.toBe(true)
      await expect(
        markCopyrightDeliveryIntentBouncedBySesMessageId({
          sesMessageId,
          recipientEmails: [delivery.recipientEmail],
        }),
      ).resolves.toBe(1)

      const written = await expectReconcileToRestoreWrittenRow(intakeId)
      expect(written[column]).toBe(true)
    })
  })
})
