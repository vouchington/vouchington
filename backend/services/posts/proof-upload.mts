import { assertCommunityContributionAllowed } from '@services/communities/restrictions/enforce'
import type { TransactionQuery } from '@data-stores/psql'
import { encryptSecret } from '@modules/token-secrets'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import { lockPostForProof } from './proof-access.mts'

export async function uploadPostProofInTransaction(
  query: TransactionQuery,
  currentUser: PrivateUser,
  postId: string,
  content: string,
) {
  const post = await lockPostForProof(query, postId)
  assert(post.created_by_id === currentUser.id, 404, 'Post not found')
  await assertCommunityContributionAllowed(currentUser, post.community_id, { query })
  const ciphertext = encryptSecret(content, `post-proof:${postId}`)
  const { rowCount } = await query(
    `/* uploadPostProof */
      INSERT INTO post_proofs (post_id, content_ciphertext)
      SELECT $1::uuid, $2
      WHERE NOT EXISTS (
        SELECT 1 FROM moderation_reports
        WHERE post_id = $1 AND reviewed_at IS NULL
          AND proof_deadline_at < statement_timestamp() AND proof_received_at IS NULL
      )
      ON CONFLICT (post_id) DO NOTHING
    `,
    [postId, ciphertext],
  )
  assert(rowCount === 1, 409, 'Proof is already attached or the deadline has passed')
  // A serializable edit waiting on our existing post lock must retry if its
  // snapshot predates this first attachment. Advance the row version without changing its timestamp.
  await query(
    `/* uploadPostProof.advancePostRowVersion */
      -- no-mistakes-disable-next-line postgres-no-generated-column-writes: the self-assignment advances only the locked row version and preserves the trigger-managed timestamp
      UPDATE posts SET updated_at = updated_at WHERE id = $1`,
    [postId],
  )
  await query(
    `/* receivePostProof */
      UPDATE moderation_reports
      SET proof_received_at = LEAST(proof_deadline_at, statement_timestamp())
      WHERE post_id = $1 AND reviewed_at IS NULL AND proof_deadline_at IS NOT NULL
        AND proof_received_at IS NULL
    `,
    [postId],
  )
}
