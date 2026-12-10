import { describe, expect, it } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import {
  linkTestCopyrightEmailIntake,
  readCopyrightIntakeLegalDelivery,
  readCopyrightIntakeAuditReview,
  readCopyrightIntakeAuditRecommendation,
  seedCopyrightIntakeLegalDelivery,
  seedCopyrightIntakeAuditReview,
} from '@voucha/test-helpers/copyright-operational-email-retention'
import { readReviewedCopyrightEmailRecommendation } from '@voucha/test-helpers/copyright-recommendation-page'
import {
  commitCopyrightEmailReceiptErasureMarker,
  readCopyrightIntakeRetentionState,
} from '@voucha/test-helpers/copyright-email-retention-state'
import { sweepCopyrightUnlinkedEmailUntilCommitted } from '@voucha/test-helpers/copyright-unlinked-email-retention-ticks'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { PASSING_COPYRIGHT_EMAIL_SES_VERDICTS } from '@voucha/test-helpers/services/copyright-notices/email-ses-verdicts'
import { declineTestCopyrightEmailIntake } from '@voucha/test-helpers/services/copyright-notices/declined-email-intake'
import { failTestCopyrightDeliveryIntent } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import { readTestCopyrightDeliveryIntentReplayFacts } from '@voucha/test-helpers/data-stores/psql/copyright-email-intake-reply-replays'
import { appendCopyrightEmailIntakeRecommendation } from './email-recommendations.mts'
import { createCopyrightEmailIntake, ErasedCopyrightEmailIntakeReplay } from './email-intakes.mts'
import { sweepUnlinkedCopyrightEmailIntakes } from './operational-retention-email-intakes.mts'
import { placeCopyrightEmailReceiptPreservationHold } from './retention-receipt-preservation.mts'

const DAY_MS = 24 * 60 * 60 * 1_000
const future = (days: number) => new Date(Date.now() + days * DAY_MS)

describe('copyright operational email intake retention', () => {
  useCopyrightOperationalCursorReservation()
  const bucket = useCopyrightEvidenceBucket()
  it('fences a failed reply in the same tick that erases the receipt', async () => {
    const { intakeId, intentId } = await declineTestCopyrightEmailIntake()
    const options = {
      now: future(91),
      retentionDays: 90,
      childLimit: 20,
      maxBatches: 1,
      intakeIds: [intakeId],
    }
    await expect(sweepUnlinkedCopyrightEmailIntakes(options)).resolves.toMatchObject({ erased: 0 })

    await failTestCopyrightDeliveryIntent(intentId)
    const failed = await readTestCopyrightDeliveryIntentReplayFacts(intentId)
    await expect(sweepUnlinkedCopyrightEmailIntakes(options)).resolves.toMatchObject({ erased: 1 })

    await expect(readTestCopyrightDeliveryIntentReplayFacts(intentId)).resolves.toEqual({
      ...failed,
      intake_source_retired_at: expect.any(Date),
    })
    await expect(readCopyrightIntakeRetentionState(intakeId)).resolves.toMatchObject({
      intakeExists: true,
      hasRawObject: false,
    })
  })

  it('preserves private intake evidence while its standalone final review is held', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const intake = await createRetentionParsedEmail('held-standalone-receipt')
    await seedCopyrightIntakeAuditReview(intake.id)
    await placeCopyrightEmailReceiptPreservationHold(reviewer, intake.id, 'court_request')
    await sweepCopyrightUnlinkedEmailUntilCommitted(intake.id, {
      now: future(91),
      retentionDays: 90,
      childLimit: 2,
      maxTicks: 10,
    })
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: true,
      receiptExists: true,
      hasRawObject: true,
    })
  })
  it('keeps the replay fence if a database child write fails after S3 deletion', async () => {
    const intake = await createRetentionParsedEmail('post-s3-database-failure')
    await bucket.put(intake.raw_storage_key)
    await commitCopyrightEmailReceiptErasureMarker(intake.id)
    let reachedPostStorageWrite = false
    await expect(
      sweepCopyrightUnlinkedEmailUntilCommitted(intake.id, {
        now: future(91),
        retentionDays: 90,
        childLimit: 2,
        maxTicks: 10,
        queryAfterStorage: transaction =>
          rejectQuery(
            transaction,
            statement => {
              if (!statement.includes('/* deleteUnlinkedCopyrightEmailRecommendations */'))
                return false
              reachedPostStorageWrite = true
              return true
            },
            'injected child delete failure after S3',
          ),
      }),
    ).rejects.toThrow('injected child delete failure after S3')
    expect(reachedPostStorageWrite).toBe(true)
    expect(await bucket.countVersions(intake.raw_storage_key)).toBe(0)
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: true,
      receiptExists: true,
      hasRawObject: true,
    })
    await expect(
      createCopyrightEmailIntake({
        sesMessageId: intake.amazon_ses_message_id,
        receivedAt: intake.received_at,
        rawStorageKey: intake.raw_storage_key,
        rawSha256: intake.raw_sha256,
        rawMimeType: intake.raw_mime_type,
        rawByteSize: intake.raw_byte_size,
        sesVerdicts: PASSING_COPYRIGHT_EMAIL_SES_VERDICTS,
      }),
    ).rejects.toBeInstanceOf(ErasedCopyrightEmailIntakeReplay)
  })

  it('keeps a linked intake and retains legal delivery after unlinked source erasure', async () => {
    const notice = await createRetentionMinimalCase()
    const linked = await createRetentionParsedEmail('linked', {
      sesMessageId: notice.initialEmailSesMessageId,
    })
    const legal = await createRetentionParsedEmail('legal')
    await linkTestCopyrightEmailIntake(linked.id, notice.noticeId)
    const deliveryId = await seedCopyrightIntakeLegalDelivery(legal.id)
    const legalDelivery = await readCopyrightIntakeLegalDelivery(deliveryId)
    await bucket.put(linked.raw_storage_key)
    await bucket.put(legal.raw_storage_key, { versions: 2 })
    await sweepCopyrightUnlinkedEmailUntilCommitted(linked.id, {
      now: future(91),
      retentionDays: 90,
      childLimit: 20,
      maxTicks: 10,
    })
    await sweepCopyrightUnlinkedEmailUntilCommitted(legal.id, {
      now: future(91),
      retentionDays: 90,
      childLimit: 20,
      maxTicks: 10,
    })
    expect(await bucket.countVersions(linked.raw_storage_key)).toBe(1)
    expect(await bucket.countVersions(legal.raw_storage_key)).toBe(0)
    expect(await readCopyrightIntakeRetentionState(linked.id)).toMatchObject({
      intakeExists: true,
      receiptExists: true,
      hasRawObject: true,
    })
    expect(await readCopyrightIntakeRetentionState(legal.id)).toMatchObject({
      intakeExists: true,
      receiptExists: true,
      hasRawObject: false,
      parseCount: 0,
      deliveryBody: 'v1:receipt',
    })
    expect(await readCopyrightIntakeLegalDelivery(deliveryId)).toEqual(legalDelivery)
  })

  it('preserves an unlinked staff decision audit row while erasing its raw private intake', async () => {
    const intake = await createRetentionParsedEmail('reviewed')
    const { reviewId, recommendationId } = await seedCopyrightIntakeAuditReview(intake.id)
    const legalReview = await readCopyrightIntakeAuditReview(reviewId)
    const referencedRecommendation = await readCopyrightIntakeAuditRecommendation(recommendationId)
    await bucket.put(intake.raw_storage_key)
    await sweepCopyrightUnlinkedEmailUntilCommitted(intake.id, {
      now: future(91),
      retentionDays: 90,
      childLimit: 20,
      maxTicks: 10,
    })
    expect(await bucket.countVersions(intake.raw_storage_key)).toBe(0)
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: true,
      receiptExists: true,
      hasRawObject: false,
      parseCount: 0,
    })
    expect(await readCopyrightIntakeAuditReview(reviewId)).toEqual(legalReview)
    expect(await readCopyrightIntakeAuditRecommendation(recommendationId)).toEqual(
      referencedRecommendation,
    )
    expect(await readReviewedCopyrightEmailRecommendation(intake.id)).toEqual({
      recommendation_id: recommendationId,
      structured_output_ciphertext: referencedRecommendation?.structured_output_ciphertext,
    })
    await expect(
      appendCopyrightEmailIntakeRecommendation({
        intakeId: intake.id,
        inputSha256: Buffer.alloc(32, 12),
        promptVersion: 'erasure-late-write',
        model: 'test-model',
        structuredOutput: { classification: 'notice' },
      }),
    ).resolves.toBe(false)
  })
})
