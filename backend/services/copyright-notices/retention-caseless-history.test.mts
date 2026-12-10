import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import {
  readCaselessCopyrightReplay,
  readRetainedRepeatReviewRationales,
  seedExpiredCaselessCopyrightReplay,
  seedExpiredRepeatReview,
} from '@voucha/test-helpers/copyright-caseless-history'
import {
  bounceTestCopyrightEmailIntakeReply,
  declineTestCopyrightEmailIntake,
} from '@voucha/test-helpers/services/copyright-notices/declined-email-intake'
import { commitCopyrightEmailReceiptErasureMarker } from '@voucha/test-helpers/copyright-email-retention-state'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { placeCopyrightEmailReceiptPreservationHold } from './retention-receipt-preservation.mts'
import { describe, expect, it } from 'vitest'
import { retireCopyrightCaselessHistoryPage } from './retention-caseless-history.mts'

describe('caseless copyright history retirement', () => {
  useCopyrightEvidenceBucket()
  it('retires only completed expired repeat-infringer reviews without a reference', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const [oldAccount, currentAccount, auditedAccount] = await Promise.all([
      createTestUserDirect(),
      createTestUserDirect(),
      createTestUserDirect(),
    ])
    const [unreferenced, referenced, audited] = await Promise.all([
      seedExpiredRepeatReview(oldAccount.id, reviewer.id, 'none'),
      seedExpiredRepeatReview(currentAccount.id, reviewer.id, 'current'),
      seedExpiredRepeatReview(auditedAccount.id, reviewer.id, 'audit'),
    ])
    await retireCopyrightCaselessHistoryPage(
      { family: 'repeatReviews', before: new Date().toISOString() },
      100,
    )
    await expect(
      readRetainedRepeatReviewRationales([unreferenced, referenced, audited]),
    ).resolves.toEqual([referenced, audited].toSorted())
  })

  it('retires caseless replay events and respects an intake hold', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const [ordinary, protectedIntake] = await Promise.all([
      declineTestCopyrightEmailIntake(),
      declineTestCopyrightEmailIntake(),
    ])
    async function createExpiredReplay(intake: typeof ordinary) {
      await bounceTestCopyrightEmailIntakeReply(intake.intentId)
      await commitCopyrightEmailReceiptErasureMarker(intake.intakeId)
      return seedExpiredCaselessCopyrightReplay(intake.intentId, reviewer.id)
    }
    const [expired, held] = await Promise.all([
      createExpiredReplay(ordinary),
      createExpiredReplay(protectedIntake),
    ])
    await placeCopyrightEmailReceiptPreservationHold(
      reviewer,
      protectedIntake.intakeId,
      'court_request',
    )
    await retireCopyrightCaselessHistoryPage(
      { family: 'deliveryReplay', before: new Date().toISOString() },
      100,
    )
    await expect(readCaselessCopyrightReplay(expired)).resolves.toBe(false)
    await expect(readCaselessCopyrightReplay(held)).resolves.toBe(true)
  })
})
