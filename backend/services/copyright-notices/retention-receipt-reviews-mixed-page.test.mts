import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { beforeEach, describe, expect, it } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import {
  readReviewedCopyrightEmailRecommendation,
  seedReviewedCopyrightEmailRecommendation,
} from '@voucha/test-helpers/copyright-recommendation-page'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  copyrightReceiptReviewFixturePriority,
  readCopyrightReceiptReview,
  seedCopyrightReceiptReview,
} from '@voucha/test-helpers/copyright-receipt-review-retirement'
import { sweepCopyrightReceiptReviews } from './retention-receipt-reviews.mts'
import { placeCopyrightEmailReceiptPreservationHold } from './retention-receipt-preservation.mts'

let oldReview: Date
const retirementCutoff = new Date('1900-01-01T00:00:00.000Z')
const dayMs = 86_400_000

async function readDatabaseTime(): Promise<number> {
  const { rows } = await write<{ now: Date }>(sql`/* readDatabaseTime */
    SELECT clock_timestamp() AS now`)
  return rows[0]!.now.getTime()
}

describe('copyright receipt review retirement limits', () => {
  it.each([0, 1.5, 5_001])('rejects an invalid receipt review page size of %s', async batchSize => {
    await expect(sweepCopyrightReceiptReviews({ batchSize, maxBatches: 1 })).rejects.toThrow(
      RangeError,
    )
  })
})

describe('mixed-outcome copyright receipt review retirement pages', () => {
  useCopyrightIntakeEnvironment()
  useCopyrightEvidenceBucket()
  beforeEach(async () => {
    oldReview = await copyrightReceiptReviewFixturePriority()
  })

  it('retires eligible receipts and defers ineligible receipts in the same page', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const retirable = await seedCopyrightReceiptReview({
      reviewerId: reviewer.id,
      reviewedAt: oldReview,
    })
    const deferredReviewedAt = new Date(oldReview.getTime() + dayMs)
    const deferred = await seedCopyrightReceiptReview({
      reviewerId: reviewer.id,
      reviewedAt: deferredReviewedAt,
    })
    await seedReviewedCopyrightEmailRecommendation(retirable.id)
    await seedReviewedCopyrightEmailRecommendation(deferred.id)
    await placeCopyrightEmailReceiptPreservationHold(reviewer, deferred.id, 'court_request')
    const beforeSweep = await readDatabaseTime()
    const result = await sweepCopyrightReceiptReviews({
      now: retirementCutoff,
      batchSize: 2,
      maxBatches: 1,
    })
    const afterSweep = await readDatabaseTime()
    expect(result).toEqual({ scanned: 2, retired: 1, hasMore: true })
    expect(await readReviewedCopyrightEmailRecommendation(retirable.id)).toBeNull()
    expect(await readReviewedCopyrightEmailRecommendation(deferred.id)).toMatchObject({
      structured_output_ciphertext: 'v1:advisory',
    })
    expect(await readCopyrightReceiptReview(retirable.id)).toMatchObject({
      amazon_ses_message_id: retirable.sesMessageId,
      review_decision: null,
      reviewed_by_id: null,
      reviewed_at: null,
      review_rationale_ciphertext: null,
    })
    const deferredRow = await readCopyrightReceiptReview(deferred.id)
    expect(deferredRow).toMatchObject({
      amazon_ses_message_id: deferred.sesMessageId,
      review_decision: 'rejected',
      reviewed_by_id: reviewer.id,
      reviewed_at: deferredReviewedAt,
      review_rationale_ciphertext: 'v1:test-rationale',
    })
    const deferredCheckAt = deferredRow?.review_retirement_check_at
    expect(deferredCheckAt).toBeInstanceOf(Date)
    if (!(deferredCheckAt instanceof Date))
      throw new Error('Expected review_retirement_check_at Date')
    expect(deferredCheckAt.getTime()).toBeGreaterThanOrEqual(beforeSweep + dayMs)
    expect(deferredCheckAt.getTime()).toBeLessThanOrEqual(afterSweep + dayMs)
  })
})
