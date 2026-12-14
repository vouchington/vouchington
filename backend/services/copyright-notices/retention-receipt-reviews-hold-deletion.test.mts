import { beforeEach, describe, expect, it } from 'vitest'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  copyrightReceiptReviewFixturePriority,
  readCopyrightReceiptHolds,
  readCopyrightReceiptReview,
  seedCopyrightReceiptReview,
  seedReleasedCopyrightReceiptHold,
} from '@voucha/test-helpers/copyright-receipt-review-retirement'
import { placeCopyrightEmailReceiptPreservationHold } from './retention-receipt-preservation.mts'
import { sweepCopyrightReceiptReviews } from './retention-receipt-reviews.mts'

let oldReview: Date
const retirementCutoff = new Date('1900-01-01T00:00:00.000Z')

describe('copyright receipt preservation hold deletion eligibility', () => {
  useCopyrightOperationalCursorReservation()
  useCopyrightIntakeEnvironment()
  useCopyrightEvidenceBucket()
  beforeEach(async () => {
    oldReview = await copyrightReceiptReviewFixturePriority()
  })

  it('keeps an expired released hold when the same receipt also has an open hold', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const receipt = await seedCopyrightReceiptReview({
      reviewerId: reviewer.id,
      reviewedAt: oldReview,
    })
    await seedReleasedCopyrightReceiptHold({
      receiptId: receipt.id,
      staffId: reviewer.id,
      releasedAt: new Date('2002-01-01T00:00:00.000Z'),
    })
    const openHold = await placeCopyrightEmailReceiptPreservationHold(
      reviewer,
      receipt.id,
      'court_request',
    )
    const result = await sweepCopyrightReceiptReviews({
      now: retirementCutoff,
      batchSize: 1,
      maxBatches: 1,
    })
    expect(result.retired).toBe(0)
    expect((await readCopyrightReceiptReview(receipt.id))?.review_decision).toBe('rejected')
    expect(await readCopyrightReceiptHolds(receipt.id)).toEqual([
      expect.objectContaining({ released_at: expect.any(Date) }),
      expect.objectContaining({ id: openHold.id, released_at: null }),
    ])
  })

  it('keeps an expired released hold when the same receipt also has a recently released hold', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const receipt = await seedCopyrightReceiptReview({
      reviewerId: reviewer.id,
      reviewedAt: oldReview,
    })
    await seedReleasedCopyrightReceiptHold({
      receiptId: receipt.id,
      staffId: reviewer.id,
      releasedAt: new Date('2002-01-01T00:00:00.000Z'),
    })
    await seedReleasedCopyrightReceiptHold({
      receiptId: receipt.id,
      staffId: reviewer.id,
      releasedAt: new Date(Date.now() - 86_400_000),
    })
    const result = await sweepCopyrightReceiptReviews({
      now: retirementCutoff,
      batchSize: 1,
      maxBatches: 1,
    })
    expect(result.retired).toBe(0)
    expect((await readCopyrightReceiptReview(receipt.id))?.review_decision).toBe('rejected')
    expect(await readCopyrightReceiptHolds(receipt.id)).toHaveLength(2)
  })

  it('deletes multiple expired released holds on an eligible receipt and retires it', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const receipt = await seedCopyrightReceiptReview({
      reviewerId: reviewer.id,
      reviewedAt: oldReview,
    })
    await seedReleasedCopyrightReceiptHold({
      receiptId: receipt.id,
      staffId: reviewer.id,
      releasedAt: new Date('2002-01-01T00:00:00.000Z'),
    })
    await seedReleasedCopyrightReceiptHold({
      receiptId: receipt.id,
      staffId: reviewer.id,
      releasedAt: new Date('2003-01-01T00:00:00.000Z'),
    })
    const result = await sweepCopyrightReceiptReviews({
      now: retirementCutoff,
      batchSize: 1,
      maxBatches: 1,
    })
    expect(result.retired).toBe(1)
    expect((await readCopyrightReceiptReview(receipt.id))?.review_decision).toBeNull()
    expect(await readCopyrightReceiptHolds(receipt.id)).toEqual([])
  })

  it.each([
    { side: 'before', offsetDays: -2, retired: 1, reviewDecision: null, remainingHolds: 0 },
    { side: 'after', offsetDays: 2, retired: 0, reviewDecision: 'rejected', remainingHolds: 1 },
  ])(
    'sweeps a hold released $side the six-year cutoff',
    async ({ offsetDays, retired, reviewDecision, remainingHolds }) => {
      const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
      const receipt = await seedCopyrightReceiptReview({
        reviewerId: reviewer.id,
        reviewedAt: oldReview,
      })
      const releasedAt = new Date()
      releasedAt.setUTCFullYear(releasedAt.getUTCFullYear() - 6)
      // Keep the fixture on the intended side even when the UTC year adjustment crosses leap day.
      releasedAt.setUTCDate(releasedAt.getUTCDate() + offsetDays)
      await seedReleasedCopyrightReceiptHold({
        receiptId: receipt.id,
        staffId: reviewer.id,
        releasedAt,
      })

      const result = await sweepCopyrightReceiptReviews({
        now: retirementCutoff,
        batchSize: 1,
        maxBatches: 1,
      })
      expect(result).toEqual({ scanned: 1, retired, hasMore: true })
      expect((await readCopyrightReceiptReview(receipt.id))?.review_decision).toBe(reviewDecision)
      expect(await readCopyrightReceiptHolds(receipt.id)).toHaveLength(remainingHolds)
    },
  )
})
