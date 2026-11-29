import { beforeEach, describe, expect, it } from 'vitest'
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
import { withTransactionCutoffHold } from '@voucha/test-helpers/copyright-receipt-review-retirement-boundary'
import { placeCopyrightEmailReceiptPreservationHold } from './retention-receipt-preservation.mts'
import { sweepCopyrightReceiptReviews } from './retention-receipt-reviews.mts'

let oldReview: Date
const retirementCutoff = new Date('1900-01-01T00:00:00.000Z')

describe('copyright receipt preservation hold deletion eligibility', () => {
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

  it('deletes a hold released exactly at the six-year cutoff and keeps one released after it', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const exactBoundary = await seedCopyrightReceiptReview({
      reviewerId: reviewer.id,
      reviewedAt: oldReview,
    })
    const exactResult = await withTransactionCutoffHold(
      { receiptId: exactBoundary.id, staffId: reviewer.id, offsetMicros: 0 },
      () => sweepCopyrightReceiptReviews({ now: retirementCutoff, batchSize: 1, maxBatches: 1 }),
    )
    expect(exactResult).toEqual({ scanned: 1, retired: 1, hasMore: true })
    expect((await readCopyrightReceiptReview(exactBoundary.id))?.review_decision).toBeNull()
    expect(await readCopyrightReceiptHolds(exactBoundary.id)).toEqual([])

    const afterCutoff = await seedCopyrightReceiptReview({
      reviewerId: reviewer.id,
      reviewedAt: new Date(oldReview.getTime() + 86_400_000),
    })
    const afterResult = await withTransactionCutoffHold(
      { receiptId: afterCutoff.id, staffId: reviewer.id, offsetMicros: 1 },
      () => sweepCopyrightReceiptReviews({ now: retirementCutoff, batchSize: 1, maxBatches: 1 }),
    )
    expect(afterResult).toEqual({ scanned: 1, retired: 0, hasMore: true })
    expect((await readCopyrightReceiptReview(afterCutoff.id))?.review_decision).toBe('rejected')
    expect(await readCopyrightReceiptHolds(afterCutoff.id)).toHaveLength(1)
  })
})
