import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

// The caller holds the post writer lock, shared with upload and verification.
export async function invalidatePostProofVerification(
  postId: string,
  { query }: { query: TransactionQuery },
) {
  await query(sql`/* invalidatePostProofVerification */
    UPDATE post_proofs
    SET review_token = uuidv7(), verified_at = NULL, verified_by_id = NULL
    WHERE post_id = ${postId}`)
}
