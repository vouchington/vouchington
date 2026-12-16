import { write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { assertNotBanned } from './get.mts'

export async function claimCommunityAdmission(
  communityId: string,
  userId: string,
  options: { query: TransactionQuery },
): Promise<void> {
  // The unique index checks the uncommitted claim until this transaction finishes, even after
  // this transaction deletes its own row. The next READ COMMITTED statement then sees the winner.
  await write(
    sql`/* claimCommunityAdmission */
    INSERT INTO community_admission_claims (community_id, user_id)
    VALUES (${communityId}, ${userId})`,
    options,
  )
  await write(
    sql`/* releaseCommunityAdmission */
    DELETE FROM community_admission_claims WHERE community_id = ${communityId} AND user_id = ${userId}`,
    options,
  )
}

export async function claimUnbannedCommunityAdmission(
  communityId: string,
  userId: string,
  options: { query: TransactionQuery },
): Promise<void> {
  await claimCommunityAdmission(communityId, userId, options)
  await assertNotBanned(communityId, userId, options)
}
