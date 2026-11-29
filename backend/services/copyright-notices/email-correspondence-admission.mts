import { lockCopyrightActionGenerationForWrite } from './action-delivery-generation.mts'
import {
  enqueueBulkApplyCopyrightActions,
  enqueueBulkApplyMediaDeliveryRegistryRecords,
} from '@queues/notifications/enqueues'
import { beginTransaction } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import {
  assertEmailReviewSource,
  assertRecommendationScope,
  retainReviewedCopyrightEmailRecommendation,
} from './email-reviewed-recommendations.mts'
import { recordClaimantMisuseEvent } from './claimant-misuse-ledger.mts'
import { COPYRIGHT_ERASED_KEY_PREFIX } from './email-erased-key.mts'
import { copyrightEmailIntakePurpose } from './email-intakes.mts'
import {
  assertNoInitialIntakeReview,
  assertRecommendationOrFallback,
  type CopyrightEmailAppealSubmission,
  type CopyrightEmailCorrespondenceKind,
  type CopyrightEmailCounterNoticeSubmission,
  type CopyrightEmailOtherSubmission,
} from './email-correspondence-guards.mts'
import { insertAdmittedCopyrightEmailSubmission } from './email-correspondence-admission-submission.mts'
import { recordAdmittedCopyrightCorrespondenceReview } from './email-correspondence-review.mts'
import { revokeCopyrightGuestCapabilitiesForWithdrawal } from './guest-capability-withdrawal.mts'

const missingCorrespondence = 'Matched copyright email correspondence not found'

type PendingCorrespondence = {
  id: string
  amazon_ses_message_id: string
  received_at: Date
  raw_storage_key: string
  raw_storage_object_id: string | null
  raw_sha256: Buffer
  raw_media_type_id: string
  raw_mime_type: string
  raw_byte_size: number
  notice_id: string
  body_ciphertext: string
}

type AdmittedCorrespondence = {
  submission_id: string
  correspondence_id: string
}

export async function admitCopyrightEmailCorrespondence(input: {
  currentUser: PrivateUser
  intakeId: string
  kind: CopyrightEmailCorrespondenceKind
  targetIds: string[]
  structuredSubmission:
    | CopyrightEmailAppealSubmission
    | CopyrightEmailCounterNoticeSubmission
    | CopyrightEmailOtherSubmission
  rationale: string
  recommendationId: string | null
  manualFallbackReason: string | null
}): Promise<{
  noticeId: string
  submissionId: string
  correspondenceId: string
  isDuplicate: boolean
}> {
  const { intakeId, recommendationId } = input
  assert(currentUserCanReviewCopyrightNotices(input.currentUser), 403, 'Forbidden')
  assertRecommendationOrFallback(recommendationId, input.manualFallbackReason)
  assert(
    (input.kind !== 'appeal' && input.kind !== 'counter_notice') || input.targetIds.length > 0,
    422,
    'Appeals and counter-notices require at least one target',
  )
  assert(
    input.kind !== 'complaint' || input.targetIds.length === 0,
    422,
    'Complaints do not name targets',
  )
  assert(
    input.rationale.trim().length > 0 && input.rationale.length <= 10_000,
    422,
    'Review rationale is required',
  )
  await using transaction = await beginTransaction()
  const { rows: owners } = await transaction<{ copyright_notice_id: string }>(sql`
    /* admitCopyrightEmailCorrespondence:identity */
    SELECT copyright_notice_id FROM copyright_notice_email_intake_notice_links
    WHERE copyright_notice_email_intake_id = ${intakeId} AND link_kind = 'thread'
  `)
  assertEmailReviewSource(owners[0], recommendationId, missingCorrespondence)
  await lockCopyrightActionGenerationForWrite(owners[0].copyright_notice_id, transaction)
  // Resolve current case facts after the trigger-written generation row is owned.
  // Only the link receives an explicit lock because its admission result is updated.
  const { rows: notices } = await transaction<{ jurisdiction: string }>(sql`
    /* admitCopyrightEmailCorrespondence:lockNotice */
    SELECT notice.jurisdiction FROM copyright_notice_email_intake_notice_links link
    JOIN copyright_notices notice ON notice.id = link.copyright_notice_id
    WHERE link.copyright_notice_email_intake_id = ${intakeId} AND link.link_kind = 'thread'
  `)
  assert(notices[0], 404, missingCorrespondence)
  const { rows } =
    await transaction<PendingCorrespondence>(sql`/* admitCopyrightEmailCorrespondence:lock */
    SELECT intake.id, intake.amazon_ses_message_id, intake.received_at,
      COALESCE(object.storage_key, ${COPYRIGHT_ERASED_KEY_PREFIX} || intake.id::text) AS raw_storage_key,
      intake.raw_storage_object_id,
      intake.raw_sha256, intake.raw_media_type_id,
        (SELECT mime_type FROM media_types WHERE id = intake.raw_media_type_id) AS raw_mime_type, intake.raw_byte_size,
      link.copyright_notice_id AS notice_id, parse.body_ciphertext
    FROM copyright_notice_email_intakes intake
    LEFT JOIN copyright_notice_storage_objects object ON object.id = intake.raw_storage_object_id
    JOIN copyright_notice_email_intake_notice_links link
      ON link.copyright_notice_email_intake_id = intake.id AND link.link_kind = 'thread'
    JOIN copyright_notice_email_intake_parses parse
      ON parse.copyright_notice_email_intake_id = intake.id AND parse.status = 'succeeded'
    WHERE intake.id = ${intakeId}
    FOR UPDATE OF link
  `)
  const pending = rows[0]
  assertEmailReviewSource(pending, recommendationId, missingCorrespondence)
  await assertNoInitialIntakeReview(transaction, intakeId)
  await assertRecommendationScope(transaction, intakeId, recommendationId)
  const { rows: admittedRows } = await transaction<
    AdmittedCorrespondence & { action: 'admitted' | 'rejected' }
  >(sql`/* admitCopyrightEmailCorrespondence:existing */
    SELECT correspondence_submission_id AS submission_id,
      correspondence_message_id AS correspondence_id,
      correspondence_action AS action
    FROM copyright_notice_email_intake_notice_links
    WHERE copyright_notice_email_intake_id = ${intakeId}
      AND correspondence_action IN ('admitted', 'rejected')
  `)
  const prior = admittedRows[0]
  if (prior) {
    assert(prior.action === 'admitted', 409, 'Copyright email correspondence was already rejected')
    return {
      noticeId: pending.notice_id,
      submissionId: prior.submission_id,
      correspondenceId: prior.correspondence_id,
      isDuplicate: true,
    }
  }
  assert(
    input.kind === 'complaint'
      ? notices[0]?.jurisdiction === 'eu_dsa'
      : notices[0]?.jurisdiction === 'us_dmca',
    422,
    'Correspondence kind does not apply to this jurisdiction',
  )
  await retainReviewedCopyrightEmailRecommendation(transaction, intakeId, recommendationId)
  const { submissionId, correspondenceId, withholdIntentIds, denialRecordIds } =
    await insertAdmittedCopyrightEmailSubmission(transaction, input, pending)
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
  await recordAdmittedCopyrightCorrespondenceReview(transaction, {
    input,
    noticeId: pending.notice_id,
    submissionId: submissionId,
    correspondenceId: correspondenceId,
    rationaleCiphertext,
    manualFallbackCiphertext,
  })
  await transaction(sql`/* admitCopyrightEmailCorrespondence:event */
    INSERT INTO copyright_notice_lifecycle_changes (copyright_notice_id, change_type, changed_by_id,
      copyright_notice_correspondence_id)
    VALUES (${pending.notice_id}, 'email_correspondence_admitted', ${input.currentUser.id}, ${correspondenceId})
  `)
  if (input.kind === 'withdrawal') {
    await recordClaimantMisuseEvent(transaction, {
      noticeId: pending.notice_id,
      event: { outcome: 'notice_withdrawn', submissionId: submissionId },
    })
    await revokeCopyrightGuestCapabilitiesForWithdrawal(transaction, {
      noticeId: pending.notice_id,
      revokedAt: new Date(),
    })
  }
  await transaction.commit()
  if (denialRecordIds.length > 0) void enqueueBulkApplyMediaDeliveryRegistryRecords(denialRecordIds)
  if (withholdIntentIds.length > 0) void enqueueBulkApplyCopyrightActions(withholdIntentIds)
  return {
    noticeId: pending.notice_id,
    submissionId: submissionId,
    correspondenceId: correspondenceId,
    isDuplicate: false,
  }
}
