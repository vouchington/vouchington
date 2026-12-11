import { getModerationReportById } from '@services/moderation-reports/get-by-id'
import { resolveModerationReport } from '@services/moderation-reports/resolve'
import { currentUserCanResolveModerationReport } from '@services/moderation-reports/authorization'
import { createPostProofRequestedNotification } from '@services/notifications/create-post-proof-requested-notification'
import { recordPostPublicationChange } from '@services/post-publication'
import type { PrivateUser } from '@services/users/types'
import { isAdminUser } from '@services/users/authorization'
import assert from 'http-assert'
import { currentUserCanVerifyPostProof, lockPostForProof } from './proof-access.mts'
import { runPostProofTransaction } from './proof-transaction.mts'
import { getPostProofDeadlineConfig } from './proof-deadline-config.mts'

export async function requestPostProof(currentUser: PrivateUser, reportId: string, deadline: Date) {
  assert(currentUserCanResolveModerationReport(currentUser), 403, 'Forbidden')
  const report = await getModerationReportById(reportId, { primary: true })
  assert(report?.reason === 'proof' && report.entity_type === 'post', 404, 'Proof flag not found')
  const postId = report.entity_id
  await runPostProofTransaction(async ({ query }) => {
    const post = await lockPostForProof(query, postId)
    assert(post.created_by_id && post.created_by_id !== currentUser.id, 403, 'Forbidden')
    const { minimumHours } = getPostProofDeadlineConfig()
    assert(
      Number.isFinite(deadline.getTime()) &&
        deadline.getTime() >= Date.now() + minimumHours * 3_600_000,
      422,
      `Choose a deadline at least ${minimumHours} hours away`,
    )
    const { rowCount } = await query(
      `/* requestPostProof */
      UPDATE moderation_reports SET proof_deadline_at = $1::timestamptz,
        proof_received_at = (
          SELECT statement_timestamp()
          FROM post_proofs
          WHERE post_id = $2
        )
      WHERE id = $3 AND reason = 'proof' AND post_id = $2
        AND reviewed_at IS NULL AND proof_deadline_at IS NULL
        AND $1::timestamptz >= statement_timestamp() + $4::integer * interval '1 hour'
        AND NOT EXISTS (
          SELECT 1 FROM post_proofs WHERE post_id = $2 AND verified_at IS NOT NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM moderation_reports active
          WHERE active.post_id = $2
            AND active.reviewed_at IS NULL AND active.proof_deadline_at IS NOT NULL
        )
    `,
      [deadline, postId, reportId, minimumHours],
    )
    assert(
      rowCount === 1,
      409,
      'The proof is verified, the request is already open, or the deadline passed',
    )
    await createPostProofRequestedNotification(
      query,
      post.created_by_id,
      postId,
      post.post_type,
      reportId,
    )
  })
}

export async function verifyPostProof(currentUser: PrivateUser, postId: string, proofId: string) {
  assert(isAdminUser(currentUser), 403, 'Forbidden')
  await runPostProofTransaction(async ({ query }) => {
    const post = await lockPostForProof(query, postId)
    assert(currentUserCanVerifyPostProof(currentUser, post), 403, 'Forbidden')
    const { rows } = await query<{ report_id: string | null }>(
      `/* verifyPostProof */
      UPDATE post_proofs
      SET verified_at = COALESCE(verified_at, CURRENT_TIMESTAMP),
          verified_by_id = COALESCE(verified_by_id, $1)
      WHERE post_id = $2 AND review_token = $3
      RETURNING (
        SELECT id FROM moderation_reports
        WHERE post_id = $2 AND reviewed_at IS NULL AND proof_deadline_at IS NOT NULL
      ) AS report_id
    `,
      [currentUser.id, postId, proofId],
    )
    const proof = rows[0]
    assert(proof, 409, 'Proof changed. Review the current attachment.')
    if (proof.report_id) {
      await resolveModerationReport(
        proof.report_id,
        { trainingEvidence: 'staff_or_user', status: 'reviewed', resolvedById: currentUser.id },
        { query },
      )
    }
    await recordPostPublicationChange(query, {
      scope: { type: 'post', postId },
      reason: 'post_updated',
    })
  })
}
