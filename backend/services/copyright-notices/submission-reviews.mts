import { lockCopyrightRepeatInfringerReviewAccounts } from './repeat-infringer-locks.mts'
import { beginTransaction } from '@data-stores/psql'
import { lockCopyrightNoticeForLegalWrite } from './last-legal-activity.mts'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { collectKeysetPages, selectSubmissionTargetIds } from './bounded-reads.mts'
import { enqueueBulkApplyCopyrightActions } from '@queues/notifications/enqueues'
import { recordCopyrightAppealReviewEffects } from './submission-review-appeal-effects.mts'
import { assertBoundedRationale } from './submission-review-email-outcome.mts'
import { enqueueCopyrightStaydownHashes } from './staydown-registration.mts'
import type { CopyrightHumanReviewAction } from './types.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'

type AppealDecision = { restrictionId: string; action: CopyrightHumanReviewAction }

export async function reviewCopyrightAppeal(
  input: {
    submissionId: string
    currentUser: PrivateUser
    recommendationId: string | null
    manualFallbackReason: string | null
    rationale: string
    decisions: AppealDecision[]
  },
  transactionOptions: Parameters<typeof beginTransaction>[0] = {},
): Promise<{ noticeId: string; reviewIds: string[] }> {
  assert(currentUserCanReviewCopyrightNotices(input.currentUser), 403, 'Forbidden')
  assertBoundedRationale(input.rationale)
  assert(
    (input.recommendationId === null) !== (input.manualFallbackReason === null),
    422,
    'Provide either recommendation_id or manual_fallback_reason',
  )
  if (input.manualFallbackReason !== null) assertBoundedRationale(input.manualFallbackReason)
  assert(input.decisions.length > 0 && input.decisions.length <= 20, 422, 'decisions are required')
  assert(
    new Set(input.decisions.map(decision => decision.restrictionId)).size ===
      input.decisions.length,
    422,
    'Restriction decisions must be unique',
  )

  await using transaction = await beginTransaction(transactionOptions)
  const { rows: appealNotices } = await transaction<{ copyright_notice_id: string }>(sql`
    /* reviewCopyrightAppeal:notice */
    SELECT copyright_notice_id FROM copyright_notice_submissions
    WHERE id = ${input.submissionId} AND kind = 'appeal'
  `)
  assert(appealNotices[0], 404, 'Copyright appeal not found')
  await lockCopyrightRepeatInfringerReviewAccounts(
    appealNotices[0].copyright_notice_id,
    transaction,
  )
  const lockedNotice = await lockCopyrightNoticeForLegalWrite(
    transaction,
    appealNotices[0].copyright_notice_id,
  )
  assert(lockedNotice, 404, 'Copyright appeal not found')
  const { rows: appealRows } = await transaction<{
    copyright_notice_id: string
    submitted_by_id: string | null
  }>(sql`/* reviewCopyrightAppeal:appeal */
    SELECT submission.copyright_notice_id, submission.submitted_by_id
    FROM copyright_notice_submissions submission
    WHERE submission.id = ${input.submissionId} AND submission.kind = 'appeal'
    FOR UPDATE OF submission
  `)
  const appeal = appealRows[0]
  assert(appeal, 404, 'Copyright appeal not found')
  if (input.recommendationId) {
    const { rows } = await transaction(sql`/* reviewCopyrightAppeal:recommendation */
      SELECT id FROM copyright_notice_appeal_recommendations
      WHERE id = ${input.recommendationId}
        AND copyright_notice_submission_id = ${input.submissionId}
        AND rationale_ciphertext IS NOT NULL
    `)
    assert(rows[0], 422, 'Appeal recommendation does not belong to this appeal')
  }
  type ExistingReviewRow = {
    id: string
    copyright_restriction_id: string
    action: CopyrightHumanReviewAction
    copyright_notice_appeal_recommendation_id: string | null
  }
  // no-mistakes-disable-next-line query-reached-per-item: collectKeysetPages reads one entity's rows in keyset pages of the configured copyright batch size; each page needs the previous page's last row
  const existingRows = await collectKeysetPages<ExistingReviewRow>(
    getCopyrightSweepLimits().batchSize,
    async (after, limit) => {
      const afterId = after?.id ?? null
      const { rows } = await transaction<ExistingReviewRow>(sql`/* reviewCopyrightAppeal:existing */
        SELECT id, copyright_restriction_id, action, copyright_notice_appeal_recommendation_id
        FROM copyright_notice_appeal_reviews
        WHERE copyright_notice_submission_id = ${input.submissionId}
          AND (${afterId}::uuid IS NULL OR id > ${afterId}::uuid)
        ORDER BY id ASC
        LIMIT ${limit}
      `)
      return rows
    },
  )
  if (existingRows.length > 0) {
    const expected = new Map(
      input.decisions.map(decision => [decision.restrictionId, decision.action]),
    )
    assert(
      existingRows.length === input.decisions.length &&
        existingRows.every(
          row =>
            expected.get(row.copyright_restriction_id) === row.action &&
            row.copyright_notice_appeal_recommendation_id === input.recommendationId,
        ),
      409,
      'Copyright appeal was already reviewed differently',
    )
    await transaction.commit()
    return { noticeId: appeal.copyright_notice_id, reviewIds: existingRows.map(row => row.id) }
  }
  const targetIds = await selectSubmissionTargetIds(transaction, input.submissionId)
  const { rows: restrictionRows } = await transaction<{
    id: string
    human_reviewed_at: Date | null
    lifted_at: Date | null
  }>(sql`/* reviewCopyrightAppeal:restrictions */
    SELECT restriction.id, restriction.human_reviewed_at, restriction.lifted_at
    FROM copyright_restrictions restriction
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    WHERE target.copyright_notice_id = ${appeal.copyright_notice_id}
      AND target.id = ANY(${targetIds})
      AND restriction.lifted_at IS NULL
    ORDER BY restriction.id
    FOR UPDATE OF restriction
  `)
  assert(
    restrictionRows.length === input.decisions.length &&
      restrictionRows.every(row =>
        input.decisions.some(decision => decision.restrictionId === row.id),
      ),
    422,
    'Appeal decisions must exactly cover every active restriction in the appeal',
  )
  const { reviewIds, reversalIntentIds, staydownImageIds } =
    await recordCopyrightAppealReviewEffects(
      input,
      appeal,
      restrictionRows,
      lockedNotice,
      transaction,
    )
  await transaction.commit()
  void enqueueBulkApplyCopyrightActions(reversalIntentIds)
  enqueueCopyrightStaydownHashes(staydownImageIds)
  return { noticeId: appeal.copyright_notice_id, reviewIds }
}
