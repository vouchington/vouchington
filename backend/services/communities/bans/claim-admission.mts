import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function claimCommunityAdmission(
  communityId: string,
  userId: string,
  query: TransactionQuery,
): Promise<void> {
  // The unique index checks the uncommitted claim until this transaction finishes, even after
  // this transaction deletes its own row. The next READ COMMITTED statement then sees the winner.
  await query(sql`/* claimCommunityAdmission */
    INSERT INTO community_admission_claims (community_id, user_id)
    VALUES (${communityId}, ${userId})`)
  await query(sql`/* releaseCommunityAdmission */
    DELETE FROM community_admission_claims WHERE community_id = ${communityId} AND user_id = ${userId}`)
}
