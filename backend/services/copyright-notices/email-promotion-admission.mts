import { beginTransaction } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { createCopyrightNoticeAggregateInTransaction } from './create.mts'
import { COPYRIGHT_ERASED_KEY_PREFIX } from './email-erased-key.mts'
import { copyrightEmailIntakePurpose, type CopyrightEmailIntake } from './email-intakes.mts'
import type { PromoteCopyrightEmailIntakeInput } from './email-promotion-input.mts'
import {
  assertEmailReviewSource,
  assertRecommendationScope,
} from './email-reviewed-recommendations.mts'
import { buildEmailNotice, recordEmailPromotion } from './email-promotion-record.mts'
import { copyrightEmailThreadChangedError } from './email-thread-write-conflict.mts'
import { assertCopyrightEmailUnresolvedReply } from './email-thread-review-path.mts'

export async function admitCopyrightEmailIntake(input: PromoteCopyrightEmailIntakeInput): Promise<{
  noticeId: string
  submissionId: string
  evidenceErased: boolean
  isDuplicate: boolean
}> {
  await using transaction = await beginTransaction()
  const { rows: intakeRows } = await transaction<
    CopyrightEmailIntake & { link_kind: 'initial' | 'thread' | null }
  >(sql`/* promoteCopyrightEmailIntake:read */
    SELECT intake.id, intake.amazon_ses_message_id, intake.received_at,
      COALESCE(object.storage_key, ${COPYRIGHT_ERASED_KEY_PREFIX} || intake.id::text) AS raw_storage_key,
      intake.raw_storage_object_id, intake.raw_sha256, intake.raw_media_type_id, intake.link_kind,
      (SELECT mime_type FROM media_types WHERE id = intake.raw_media_type_id) AS raw_mime_type, intake.raw_byte_size
    FROM copyright_notice_email_intakes intake
    LEFT JOIN copyright_notice_storage_objects object ON object.id = intake.raw_storage_object_id
    WHERE intake.id = ${input.intakeId} AND intake.erased_at IS NULL
  `)
  const intake = intakeRows[0]
  assertEmailReviewSource(intake, input.recommendationId)
  const { rows: priorPromotions } = await transaction<{
    decision: string
    promoted_copyright_notice_id: string | null
    submission_id: string | null
    evidence_erased: boolean
  }>(
    sql`/* promoteCopyrightEmailIntake:priorPromotion */
      SELECT receipt.review_decision AS decision,
        receipt.copyright_notice_id AS promoted_copyright_notice_id, submission.id AS submission_id,
        notice.evidence_erased_at IS NOT NULL AS evidence_erased
      FROM copyright_notice_email_intakes receipt
      LEFT JOIN copyright_notice_submissions submission
        ON submission.copyright_notice_id = receipt.copyright_notice_id
        AND submission.kind = 'notice' AND submission.source_kind <> 'staff'
      LEFT JOIN copyright_notices notice ON notice.id = receipt.copyright_notice_id
      WHERE receipt.id = ${intake.id} AND receipt.review_decision IS NOT NULL
      LIMIT 1
    `,
  )
  const prior = priorPromotions[0]
  if (prior) {
    assert(prior.decision !== 'legal_process', 409, 'Copyright email intake is legal process')
    assert(
      prior.decision === 'approved' && prior.promoted_copyright_notice_id && prior.submission_id,
      409,
      'Copyright email intake was already rejected',
    )
    await transaction.commit()
    return {
      noticeId: prior.promoted_copyright_notice_id,
      submissionId: prior.submission_id,
      evidenceErased: prior.evidence_erased,
      isDuplicate: true,
    }
  }
  assert(
    intake.link_kind !== 'thread',
    409,
    'Thread-linked copyright email cannot be approved as an initial intake',
  )
  await assertCopyrightEmailUnresolvedReply(transaction, intake.id)
  assertEmailReviewSource(intake.raw_storage_object_id, input.recommendationId)
  await assertRecommendationScope(transaction, intake.id, input.recommendationId)
  await requireCompletedCopyrightEmailParse(transaction, intake.id)
  const purpose = copyrightEmailIntakePurpose(intake.amazon_ses_message_id)
  const notice = await createCopyrightNoticeAggregateInTransaction(
    buildEmailNotice(input, purpose, intake.received_at),
    transaction,
  )
  const submissionId = await recordEmailPromotion(transaction, intake, notice.id, input, purpose)
  await transaction.commit()
  return { noticeId: notice.id, submissionId, evidenceErased: false, isDuplicate: false }
}

async function requireCompletedCopyrightEmailParse(
  transaction: Awaited<ReturnType<typeof beginTransaction>>,
  intakeId: string,
): Promise<void> {
  const { rows } = await transaction(sql`/* promoteCopyrightEmailIntake:completedParse */
    SELECT 1 FROM copyright_notice_email_intakes
    WHERE id = ${intakeId} AND parse_status IS NOT NULL
    LIMIT 1`)
  if (!rows[0]) throw copyrightEmailThreadChangedError()
}
