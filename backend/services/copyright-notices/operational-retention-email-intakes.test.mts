import { describe, expect, it } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import { useCopyrightOperationalCursorReservation } from '@voucha/test-helpers/copyright-operational-cursor-reservation'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { positionCopyrightOperationalCursor } from '@voucha/test-helpers/copyright-operational-retention'
import {
  linkTestCopyrightEmailIntake,
  readCopyrightIntakeLegalDelivery,
  readCopyrightIntakeAuditReview,
  readCopyrightIntakeAuditRecommendation,
  seedCopyrightIntakeLegalDelivery,
  seedCopyrightIntakeAuditReview,
  seedTestCopyrightAncestorEdge,
} from '@voucha/test-helpers/copyright-operational-email-retention'
import {
  readReviewedCopyrightEmailRecommendation,
  reinsertCopyrightEmailRecommendationForTest,
} from '@voucha/test-helpers/copyright-recommendation-page'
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
import { createCopyrightEmailIntake, ErasedCopyrightEmailIntakeReplay } from './email-intakes.mts'
import { sweepUnlinkedCopyrightEmailIntakes } from './operational-retention-email-intakes.mts'
import {
  placeCopyrightEmailReceiptPreservationHold,
  releaseCopyrightEmailReceiptPreservationHold,
} from './retention-receipt-preservation.mts'

const DAY_MS = 24 * 60 * 60 * 1_000
const future = (days: number) => new Date(Date.now() + days * DAY_MS)

describe('copyright operational email intake retention', () => {
  useCopyrightOperationalCursorReservation()
  const bucket = useCopyrightEvidenceBucket()
  it('fences a failed reply in the same tick that erases the receipt', async () => {
    const { intakeId, intentId } = await declineTestCopyrightEmailIntake()
    const options = { now: future(91), retentionDays: 90, childLimit: 20, maxBatches: 1 }
    await positionCopyrightOperationalCursor('unlinked_email_intakes', intakeId)
    await expect(sweepUnlinkedCopyrightEmailIntakes(options)).resolves.toMatchObject({ erased: 0 })

    await failTestCopyrightDeliveryIntent(intentId)
    const failed = await readTestCopyrightDeliveryIntentReplayFacts(intentId)
    await positionCopyrightOperationalCursor('unlinked_email_intakes', intakeId)
    await expect(sweepUnlinkedCopyrightEmailIntakes(options)).resolves.toMatchObject({ erased: 1 })

    await expect(readTestCopyrightDeliveryIntentReplayFacts(intentId)).resolves.toEqual({
      ...failed,
      intake_source_retired_at: expect.any(Date),
    })
    await expect(readCopyrightIntakeRetentionState(intakeId)).resolves.toMatchObject({
      hasRawObject: true,
    })
  })

  it.each([false, true])(
    'preserves private intake evidence while held, with erasure started=%s',
    async erasureStarted => {
      const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
      const intake = await createRetentionParsedEmail('held-standalone-receipt')
      await seedCopyrightIntakeAuditReview(intake.id)
      await bucket.put(intake.raw_storage_key)
      const options = { now: future(91), retentionDays: 90, childLimit: 20 }
      if (erasureStarted) await commitCopyrightEmailReceiptErasureMarker(intake.id)
      const hold = await placeCopyrightEmailReceiptPreservationHold(
        reviewer,
        intake.id,
        'court_request',
      )
      await positionCopyrightOperationalCursor('unlinked_email_intakes', intake.id)
      await sweepCopyrightUnlinkedEmailUntilCommitted(intake.id, { ...options, maxTicks: 10 })
      expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
        intakeExists: true,
        receiptExists: true,
        hasRawObject: true,
        parseCount: 1,
      })
      expect(await bucket.countVersions(intake.raw_storage_key)).toBe(1)

      await releaseCopyrightEmailReceiptPreservationHold(reviewer, intake.id, hold.id)
      await positionCopyrightOperationalCursor('unlinked_email_intakes', intake.id)
      await sweepCopyrightUnlinkedEmailUntilCommitted(intake.id, { ...options, maxTicks: 10 })
      expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
        intakeExists: false,
        receiptExists: true,
      })
      expect(await bucket.countVersions(intake.raw_storage_key)).toBe(0)
    },
  )
  it('keeps the replay fence if a database child write fails after S3 deletion', async () => {
    const intake = await createRetentionParsedEmail('post-s3-database-failure')
    await bucket.put(intake.raw_storage_key)
    await commitCopyrightEmailReceiptErasureMarker(intake.id)
    await positionCopyrightOperationalCursor('unlinked_email_intakes', intake.id)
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
    await positionCopyrightOperationalCursor('unlinked_email_intakes', linked.id)
    await sweepCopyrightUnlinkedEmailUntilCommitted(linked.id, {
      now: future(91),
      retentionDays: 90,
      childLimit: 20,
      maxTicks: 10,
    })
    await positionCopyrightOperationalCursor('unlinked_email_intakes', legal.id)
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
      intakeExists: false,
      receiptExists: true,
      hasRawObject: false,
      parseCount: 0,
      deliveryBody: 'v1:receipt',
    })
    expect(await readCopyrightIntakeLegalDelivery(deliveryId)).toEqual(legalDelivery)
  })

  it('erases an unlinked intake while keeping both directions of linked-case ancestry', async () => {
    const notice = await createRetentionMinimalCase()
    const linked = await createRetentionParsedEmail('linked-ancestry', {
      sesMessageId: notice.initialEmailSesMessageId,
    })
    const unlinked = await createRetentionParsedEmail('unlinked-ancestry')
    const other = await createRetentionParsedEmail('other-ancestry')
    await linkTestCopyrightEmailIntake(linked.id, notice.noticeId)
    await seedTestCopyrightAncestorEdge(unlinked.id, linked.id)
    await seedTestCopyrightAncestorEdge(linked.id, unlinked.id)
    await seedTestCopyrightAncestorEdge(unlinked.id, other.id)
    await bucket.put(unlinked.raw_storage_key)
    await positionCopyrightOperationalCursor('unlinked_email_intakes', unlinked.id)
    const injectedSerializationFailure = Object.assign(
      new Error('owned unlinked email retention page serialization failure'),
      { code: '40001' },
    )
    let reachedInjectedAbort = false
    await sweepCopyrightUnlinkedEmailUntilCommitted(unlinked.id, {
      now: future(91),
      retentionDays: 90,
      childLimit: 1,
      // The original 30-page bound covers this fixture and its one forced aborted tick.
      maxTicks: 30,
      queryAfterStorage: transaction =>
        reachedInjectedAbort
          ? transaction
          : rejectQuery(
              transaction,
              statement => {
                if (!statement.includes('/* deleteUnlinkedCopyrightEmailRecommendations */'))
                  return false
                reachedInjectedAbort = true
                return true
              },
              injectedSerializationFailure,
            ),
    })
    expect(reachedInjectedAbort).toBe(true)
    expect(await readCopyrightIntakeRetentionState(unlinked.id)).toMatchObject({
      intakeExists: false,
      receiptExists: true,
      ancestorCount: 2,
    })
    expect(await bucket.countVersions(unlinked.raw_storage_key)).toBe(0)
  })

  it('preserves an unlinked staff decision audit row while erasing its raw private intake', async () => {
    const intake = await createRetentionParsedEmail('reviewed')
    const { reviewId, recommendationId } = await seedCopyrightIntakeAuditReview(intake.id)
    const legalReview = await readCopyrightIntakeAuditReview(reviewId)
    const referencedRecommendation = await readCopyrightIntakeAuditRecommendation(recommendationId)
    await bucket.put(intake.raw_storage_key)
    await positionCopyrightOperationalCursor('unlinked_email_intakes', intake.id)
    await sweepCopyrightUnlinkedEmailUntilCommitted(intake.id, {
      now: future(91),
      retentionDays: 90,
      childLimit: 20,
      maxTicks: 10,
    })
    expect(await bucket.countVersions(intake.raw_storage_key)).toBe(0)
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: false,
      receiptExists: true,
      hasRawObject: false,
      parseCount: 0,
    })
    expect(await readCopyrightIntakeAuditReview(reviewId)).toEqual(legalReview)
    expect(await readCopyrightIntakeAuditRecommendation(recommendationId)).toBeNull()
    expect(await readReviewedCopyrightEmailRecommendation(intake.id)).toEqual({
      recommendation_id: recommendationId,
      structured_output_ciphertext: referencedRecommendation?.structured_output_ciphertext,
    })
    await expect(
      reinsertCopyrightEmailRecommendationForTest(intake.id, recommendationId),
    ).rejects.toThrow('copyright email intake is under retention erasure')
  })
})
