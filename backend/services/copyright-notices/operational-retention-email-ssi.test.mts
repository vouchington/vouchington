import { randomUUID } from 'node:crypto'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import {
  createUnparsedCopyrightEmailIntake,
  readCopyrightEmailPromotionEffects,
} from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { readCopyrightEmailIntakeNoticeLinks } from '@voucha/test-helpers/data-stores/psql/copyright-email-intakes'
import { copyrightEmailPromotionInput } from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'
import {
  rejectQuery,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import { withCopyrightEmailErasureTransaction } from '@voucha/test-helpers/copyright-email-erasure-transaction'
import {
  seedTestCopyrightAncestorEdge,
  insertStandaloneCopyrightEmailReview,
  readCopyrightThreadReferenceState,
} from '@voucha/test-helpers/copyright-operational-email-retention'
import {
  commitCopyrightEmailReceiptErasureMarker,
  eraseCopyrightEmailIntakeThroughRetention,
  readCopyrightEmailReceiptErasedAt,
  readCopyrightIntakeRetentionState,
} from '@voucha/test-helpers/copyright-email-retention-state'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { promoteCopyrightEmailIntake } from './email-promotion.mts'
import { getCopyrightStaffEmailIntake } from './read-models-staff-email-intake.mts'
import { insertCopyrightEmailIntakeNoticeLink } from './email-thread-link.mts'
import { admitCopyrightEmailRecommendationRun } from './email-recommendation-runs.mts'
import { createRetentionMinimalCase } from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { hasLiveCopyrightEmailSource } from './email-thread-source.mts'
import { rejectCopyrightEmailCorrespondence } from './email-correspondence-rejection.mts'
import { recordCopyrightEmailThreadReferences } from './email-threading.mts'
import { eraseIntakePage } from './operational-retention-email-intake-page.mts'

const DAY_MS = 24 * 60 * 60 * 1_000
const future = (days: number) => new Date(Date.now() + days * DAY_MS)

describe('copyright unlinked email erasure boundaries', () => {
  const bucket = useCopyrightEvidenceBucket()
  it('rejects promotion when the erasure marker commits first', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createUnparsedCopyrightEmailIntake()
    const input = await copyrightEmailPromotionInput(moderator, intake.id)
    await bucket.put(intake.raw_storage_key)
    await commitCopyrightEmailReceiptErasureMarker(intake.id)
    const promotion = await promoteCopyrightEmailIntake(input)
      .then(value => ({ status: 'fulfilled' as const, value }))
      .catch((err: unknown) => ({ status: 'rejected' as const, error: err }))
    expect(promotion).toMatchObject({ status: 'rejected', error: { status: 404 } })
    expect(await readCopyrightEmailReceiptErasedAt(intake.id)).not.toBeNull()
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(
      await readCopyrightEmailPromotionEffects(intake.id, input.targets[0]!.placementId),
    ).toMatchObject({ reviews: 0, evidence: 0, notice_targets: 0 })
    expect(await bucket.countVersions(intake.raw_storage_key)).toBe(1)
  })
  it('hides an in-flight link and drains an edge committed after its cleanup stage', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const notice = await createRetentionMinimalCase()
    const intake = await createRetentionParsedEmail('late-link')
    const lateAncestor = await createRetentionParsedEmail('late-ancestor')
    const firstAncestor = await createRetentionParsedEmail('first-ancestor')
    await bucket.put(intake.raw_storage_key)
    expect(await admitCopyrightEmailRecommendationRun(intake.id)).toEqual(expect.any(String))

    await using link = await beginTransaction()
    await using edge = await beginTransaction()
    expect(
      await insertCopyrightEmailIntakeNoticeLink(link, {
        intakeId: intake.id,
        noticeId: notice.noticeId,
        linkKind: 'thread',
      }),
    ).toBe(true)
    await seedTestCopyrightAncestorEdge(intake.id, firstAncestor.id)
    await seedTestCopyrightAncestorEdge(intake.id, lateAncestor.id, edge)
    await commitCopyrightEmailReceiptErasureMarker(intake.id)
    await link.commit()
    expect(await getCopyrightStaffEmailIntake(intake.id, moderator)).toBeNull()
    expect(await admitCopyrightEmailRecommendationRun(intake.id)).toBeNull()
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toHaveLength(1)
    await expect(
      rejectCopyrightEmailCorrespondence({
        currentUser: moderator,
        intakeId: intake.id,
        kind: 'supplement',
        rationale: 'Reviewed reply',
        recommendationId: null,
        manualFallbackReason: 'Staff reviewed the email',
      }),
    ).rejects.toMatchObject({ status: 404 })

    await withCopyrightEmailErasureTransaction(transaction =>
      eraseIntakePage(transaction, intake.id, future(1), 20),
    )
    let committedLateEdge = false
    const restore = runBeforePostgresStatementForTest(
      '/* deleteUnlinkedCopyrightEmailIntake */',
      async () => {
        await edge.commit()
        committedLateEdge = true
      },
    )
    try {
      await expect(
        withCopyrightEmailErasureTransaction(transaction =>
          eraseIntakePage(transaction, intake.id, future(1), 20),
        ),
      ).resolves.toEqual({ complete: false, erased: true })
    } finally {
      restore()
    }
    expect(committedLateEdge).toBe(true)
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: true,
      hasRawObject: false,
      parseCount: 0,
      ancestorCount: 1,
    })
    await eraseCopyrightEmailIntakeThroughRetention(intake.id)
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: false,
      receiptExists: true,
      ancestorCount: 0,
    })
    await expect(seedTestCopyrightAncestorEdge(intake.id, lateAncestor.id)).rejects.toMatchObject({
      code: '23514',
      message: 'copyright email intake is under retention erasure',
    })
  })

  it('rejects a writer with a stale source snapshot when the intake deletion commits first', async () => {
    const intake = await createUnparsedCopyrightEmailIntake()
    const ancestor = await createUnparsedCopyrightEmailIntake()
    await using writer = await beginTransaction({ isolationLevel: 'repeatable read' })
    expect(await hasLiveCopyrightEmailSource(writer, intake.id)).toBe(true)
    await eraseCopyrightEmailIntakeThroughRetention(intake.id)
    expect(await hasLiveCopyrightEmailSource(writer, intake.id)).toBe(true)
    await expect(
      seedTestCopyrightAncestorEdge(intake.id, ancestor.id, writer),
    ).rejects.toMatchObject({ code: '40001' })
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: false,
      receiptExists: true,
      ancestorCount: 0,
    })
  })

  it('rejects receipt-only review inserts on the monthly partition after the marker', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const intake = await createUnparsedCopyrightEmailIntake()
    await expect(insertStandaloneCopyrightEmailReview(intake.id, moderator.id)).resolves.toMatch(
      /__p_\d{4}_\d{2}$/,
    )
    await commitCopyrightEmailReceiptErasureMarker(intake.id)
    await expect(
      insertStandaloneCopyrightEmailReview(intake.id, moderator.id),
    ).rejects.toMatchObject({
      code: '23514',
      message: 'copyright email intake is under retention erasure',
    })
  })

  it('does not admit references after the unlinked erasure marker commits', async () => {
    const intake = await createRetentionParsedEmail('reference-after-erasure-marker')
    await bucket.put(intake.raw_storage_key)
    const beforeReferences = await readCopyrightThreadReferenceState(intake.id)
    const input = {
      intakeId: intake.id,
      messageId: `<late-${randomUUID()}@example.test>`,
      inReplyTo: [],
      references: [],
    }
    await commitCopyrightEmailReceiptErasureMarker(intake.id)
    const writer = await recordCopyrightEmailThreadReferences(input)
      .then(value => ({ status: 'fulfilled' as const, value }))
      .catch((err: unknown) => ({ status: 'rejected' as const, error: err }))
    expect(writer).toEqual({ status: 'fulfilled', value: null })
    expect(await readCopyrightEmailReceiptErasedAt(intake.id)).not.toBeNull()
    expect(await readCopyrightThreadReferenceState(intake.id)).toEqual(beforeReferences)
    expect(await readCopyrightEmailIntakeNoticeLinks(intake.id)).toEqual([])
    expect(await bucket.countVersions(intake.raw_storage_key)).toBe(1)
  })
  it.each(['40001', '40P01'])(
    'rolls back its owned intake after a post-storage %s abort',
    async code => {
      const foreign = await createRetentionParsedEmail('foreign-unlinked-page-conflict')
      const intake = await createRetentionParsedEmail('unlinked-page-conflict')
      await bucket.put(intake.raw_storage_key)
      await bucket.put(foreign.raw_storage_key)
      await commitCopyrightEmailReceiptErasureMarker(intake.id)
      const foreignBefore = await readCopyrightIntakeRetentionState(foreign.id)
      await withCopyrightEmailErasureTransaction(transaction =>
        eraseIntakePage(transaction, intake.id, future(1), 20),
      )
      const before = await readCopyrightIntakeRetentionState(intake.id)
      const erasedAt = await readCopyrightEmailReceiptErasedAt(intake.id)
      expect(erasedAt).not.toBeNull()
      const failure = Object.assign(new Error('unlinked erasure serialization conflict'), {
        code,
      })
      let reachedPostStorageWrite = false
      expect(before.intakeExists).toBe(true)
      await expect(
        withCopyrightEmailErasureTransaction(transaction =>
          eraseIntakePage(
            rejectQuery(
              transaction,
              statement => {
                if (!statement.includes('/* clearUnlinkedCopyrightEmailStorageObject */'))
                  return false
                reachedPostStorageWrite = true
                return true
              },
              failure,
            ),
            intake.id,
            future(1),
            20,
          ),
        ),
      ).rejects.toMatchObject({ code })
      expect(reachedPostStorageWrite).toBe(true)
      expect(await readCopyrightIntakeRetentionState(intake.id)).toEqual(before)
      expect(await readCopyrightEmailReceiptErasedAt(intake.id)).toEqual(erasedAt)
      expect(await bucket.countVersions(intake.raw_storage_key)).toBe(0)
      expect(await readCopyrightEmailReceiptErasedAt(foreign.id)).toBeNull()
      expect(await readCopyrightIntakeRetentionState(foreign.id)).toEqual(foreignBefore)
      expect(await bucket.countVersions(foreign.raw_storage_key)).toBe(1)
    },
  )
})
