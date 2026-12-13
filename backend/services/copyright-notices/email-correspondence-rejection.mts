import { beginTransaction } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { lockCopyrightActionGenerationForWrite } from './action-delivery-generation.mts'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { copyrightEmailIntakePurpose } from './email-intakes.mts'
import {
  assertNoInitialIntakeReview,
  assertRecommendationOrFallback,
  type CopyrightEmailCorrespondenceKind,
} from './email-correspondence-guards.mts'
import {
  assertEmailReviewSource,
  assertRecommendationScope,
} from './email-reviewed-recommendations.mts'
import { recordRejectedCopyrightCorrespondenceReview } from './email-correspondence-review.mts'

export async function rejectCopyrightEmailCorrespondence(input: {
  currentUser: PrivateUser
  intakeId: string
  kind: CopyrightEmailCorrespondenceKind
  targetIds?: string[]
  rationale: string
  recommendationId: string | null
  manualFallbackReason: string | null
}): Promise<{ noticeId: string; isDuplicate: boolean }> {
  assert(currentUserCanReviewCopyrightNotices(input.currentUser), 403, 'Forbidden')
  assert(
    input.rationale.trim().length > 0 && input.rationale.length <= 10_000,
    422,
    'Review rationale is required',
  )
  assertRecommendationOrFallback(input.recommendationId, input.manualFallbackReason)
  await using transaction = await beginTransaction()
  const { rows: owners } = await transaction<{ copyright_notice_id: string }>(sql`
    /* rejectCopyrightEmailCorrespondence:identity */
    SELECT copyright_notice_id FROM copyright_notice_email_intakes
    WHERE id = ${input.intakeId} AND link_kind = 'thread'
  `)
  assertEmailReviewSource(
    owners[0],
    input.recommendationId,
    'Matched copyright email correspondence not found',
  )
  // Rejection writes the case generation through its review and lifecycle triggers.
  await lockCopyrightActionGenerationForWrite(owners[0].copyright_notice_id, transaction)
  // lock-reason: prevents: case and intake lock inversion; writer: email recommendation publication.
  // The correspondence foreign key would otherwise wait on the case while holding the intake.
  const { rows: notices } = await transaction(sql`
    /* rejectCopyrightEmailCorrespondence:lockNotice */
    SELECT id FROM copyright_notices
    WHERE id = ${owners[0].copyright_notice_id} AND evidence_erased_at IS NULL FOR UPDATE
  `)
  assertEmailReviewSource(
    notices[0],
    input.recommendationId,
    'Matched copyright email correspondence not found',
  )
  const { rows } = await transaction<{
    notice_id: string
    amazon_ses_message_id: string
  }>(sql`/* rejectCopyrightEmailCorrespondence:lock */
    SELECT intake.copyright_notice_id AS notice_id, intake.amazon_ses_message_id
    FROM copyright_notice_email_intakes intake
    WHERE intake.id = ${input.intakeId} AND intake.link_kind = 'thread' AND intake.erased_at IS NULL
    FOR UPDATE OF intake
  `)
  const pending = rows[0]
  assertEmailReviewSource(
    pending,
    input.recommendationId,
    'Matched copyright email correspondence not found',
  )
  await assertNoInitialIntakeReview(transaction, input.intakeId)
  await assertRecommendationScope(transaction, input.intakeId, input.recommendationId)
  const { rows: existingRows } = await transaction<{
    action: 'admitted' | 'rejected'
  }>(sql`/* rejectCopyrightEmailCorrespondence:existing */
    SELECT correspondence_action AS action FROM copyright_notice_email_intakes
    WHERE id = ${input.intakeId}
      AND correspondence_action IN ('admitted', 'rejected')
  `)
  if (existingRows[0]) {
    assert(
      existingRows[0].action === 'rejected',
      409,
      'Copyright email correspondence was already admitted',
    )
    await transaction.commit()
    return { noticeId: pending.notice_id, isDuplicate: true }
  }
  const rationaleCiphertext = encryptSecret(
    input.rationale,
    copyrightEmailIntakePurpose(pending.amazon_ses_message_id),
  )
  const manualFallbackCiphertext = input.manualFallbackReason
    ? encryptSecret(
        input.manualFallbackReason,
        copyrightEmailIntakePurpose(pending.amazon_ses_message_id),
      )
    : null
  await recordRejectedCopyrightCorrespondenceReview(transaction, {
    input,
    noticeId: pending.notice_id,
    rationaleCiphertext,
    manualFallbackCiphertext,
  })
  await transaction(sql`/* rejectCopyrightEmailCorrespondence:event */
    INSERT INTO copyright_notice_lifecycle_changes (copyright_notice_id, change_type, changed_by_id,
      copyright_notice_email_intake_id)
    VALUES (${pending.notice_id}, 'email_correspondence_rejected', ${input.currentUser.id}, ${input.intakeId})
  `)
  await transaction.commit()
  return { noticeId: pending.notice_id, isDuplicate: false }
}
