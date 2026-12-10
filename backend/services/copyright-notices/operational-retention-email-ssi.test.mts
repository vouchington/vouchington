import { createTestUser } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import { waitForCopyrightEmailMarkerBeforeWriter } from '@voucha/test-helpers/copyright-email-retention-lock-order'
import {
  createUnparsedCopyrightEmailIntake,
  readCopyrightEmailPromotionEffects,
} from '@voucha/test-helpers/copyright-email-intake-fixtures'
import { readCopyrightEmailIntakeNoticeLinks } from '@voucha/test-helpers/data-stores/psql/copyright-email-intakes'
import { copyrightEmailPromotionInput } from '@voucha/test-helpers/services/copyright-notices/email-thread-cases'
import { withCopyrightEmailErasureTransaction } from '@voucha/test-helpers/copyright-email-erasure-transaction'
import { readCopyrightIntakeRecommendationCount } from '@voucha/test-helpers/copyright-operational-email-retention'
import {
  commitCopyrightEmailReceiptErasureMarker,
  readCopyrightEmailReceiptErasedAt,
  readCopyrightIntakeRetentionState,
} from '@voucha/test-helpers/copyright-email-retention-state'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { promoteCopyrightEmailIntake } from './email-promotion.mts'
import { appendCopyrightEmailIntakeRecommendation } from './email-recommendations.mts'
import { markUnlinkedCopyrightEmailIntakeErased } from './operational-retention-email-intake-page.mts'

const DAY_MS = 24 * 60 * 60 * 1_000
const future = (days: number) => new Date(Date.now() + days * DAY_MS)

describe('copyright unlinked email retention', () => {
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
  it('keeps a racing recommendation out after private intake erasure', async () => {
    const intake = await createRetentionParsedEmail('recommendation-after-erasure-marker')
    await bucket.put(intake.raw_storage_key)
    const { erasure, appended } = await waitForCopyrightEmailMarkerBeforeWriter(
      intake.id,
      () =>
        withCopyrightEmailErasureTransaction(transaction =>
          markUnlinkedCopyrightEmailIntakeErased(transaction, intake.id, future(1)),
        ),
      () =>
        appendCopyrightEmailIntakeRecommendation({
          intakeId: intake.id,
          inputSha256: Buffer.alloc(32, 8),
          promptVersion: 'marker-race',
          model: 'test-model',
          structuredOutput: { summary: 'Late recommendation' },
        }),
    )
    expect(erasure).toEqual({ status: 'fulfilled', value: true })
    expect(appended).toEqual({ status: 'fulfilled', value: false })
    expect(await readCopyrightEmailReceiptErasedAt(intake.id)).not.toBeNull()
    expect(await readCopyrightIntakeRecommendationCount(intake.id)).toBe(0)
    expect(await readCopyrightIntakeRetentionState(intake.id)).toMatchObject({
      intakeExists: true,
      parseCount: 0,
      attachmentCount: 0,
    })
  })
})
