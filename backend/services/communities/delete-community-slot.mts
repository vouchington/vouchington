import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

/** Access loss releases even paused slots and applies while moderator evals are disabled. */
export async function deleteCommunitySlot(
  query: TransactionQuery,
  communityId: string,
  userId: string,
) {
  await query(sql`
    /* deleteCommunitySlot */
    DELETE FROM community_classifier_slots WHERE community_id = ${communityId} AND user_id = ${userId}
  `)
}
