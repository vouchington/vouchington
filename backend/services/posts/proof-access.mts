import assert from 'http-assert'
import sql from 'sql-template-strings'
import { write, type TransactionQuery } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import type { PostType } from './types.mts'
import { isAdminUser } from '@services/users/authorization'
import { lockDelegatedPostThread } from './delegated-write-locks.mts'

export function currentUserCanVerifyPostProof(
  currentUser: PrivateUser,
  post: { created_by_id: string | null },
): boolean {
  return (
    isAdminUser(currentUser) && !currentUser.suspended_at && post.created_by_id !== currentUser.id
  )
}

export async function getPostProofState(currentUser: PrivateUser, postId: string) {
  const { rows } = await write<{
    created_by_id: string | null
    proof_id: string | null
    proof_verified: boolean
    proof_deadline_at: Date | null
    legal_hold: boolean
  }>(sql`/* getPostProofState */
    SELECT post.created_by_id, proof.review_token AS proof_id, proof.verified_at IS NOT NULL AS proof_verified,
      report.proof_deadline_at,
      EXISTS (
        SELECT 1 FROM post_proof_legal_holds hold
        WHERE hold.post_id = post.id AND hold.released_at IS NULL
      ) AS legal_hold
    FROM posts post
    LEFT JOIN post_proofs proof ON proof.post_id = post.id
    LEFT JOIN moderation_reports report ON report.post_id = post.id
      AND report.proof_deadline_at IS NOT NULL AND report.reviewed_at IS NULL
    WHERE post.id = ${postId} AND post.deleted_at IS NULL AND post.post_type <> 'comment'
      AND (${isAdminUser(currentUser)} OR post.created_by_id = ${currentUser.id})
  `)
  const row = rows[0]
  assert(row, 404, 'Post not found')
  const isAdmin = isAdminUser(currentUser)
  return {
    hasProof: row.proof_id !== null,
    proofId: isAdmin ? row.proof_id : null,
    canVerify: currentUserCanVerifyPostProof(currentUser, row),
    proofVerified: row.proof_verified,
    proofRequestedUntil: row.proof_deadline_at,
    legalHold: row.legal_hold,
  }
}

export async function lockPostForProof(query: TransactionQuery, postId: string) {
  // Use the same post-row writer lock as deletion so a post cannot disappear during a proof write.
  await lockDelegatedPostThread(postId, { query })
  const { rows } = await query<{
    created_by_id: string | null
    post_type: PostType
    rejected_at: Date | null
    legal_hold: boolean
  }>(
    sql`/* loadPostForProof */
      SELECT post.created_by_id, post.post_type, post.rejected_at, EXISTS (
        SELECT 1 FROM post_proof_legal_holds hold
        WHERE hold.post_id = post.id AND hold.released_at IS NULL
      ) AS legal_hold
      FROM posts post
      WHERE post.id = ${postId} AND post.deleted_at IS NULL AND post.post_type <> 'comment'
    `,
  )
  const row = rows[0]
  assert(row, 404, 'Post not found')
  return row
}

export function isPostProofLegalHoldError(error: unknown): boolean {
  return (
    error instanceof Error && 'constraint' in error && error.constraint === 'post_proof_legal_hold'
  )
}
