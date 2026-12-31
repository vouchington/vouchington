import { getMinUuidv7ForDate } from '@modules/utils'
import type {
  FederationRetentionPosition,
  FederationRetentionQuery,
} from './cleanup-federation.types.mts'

// Sends, failures and deleted shares expire after seven days. Published profile history lasts a year.
const PROFILE_EXTENSION_MS = (365 - 7) * 86_400_000

export async function listRetentionCandidates(
  query: FederationRetentionQuery,
  cutoffAt: Date,
  limit: number,
): Promise<FederationRetentionPosition[]> {
  const { rows } = await query<{ id: string }>(
    `/* listFollowerDistributionRetentionCandidates */
     SELECT id FROM follower_distributions
     WHERE id < $1::uuid AND (completed_at IS NOT NULL OR failed_at IS NOT NULL)
       AND (action IN ('post_send', 'rss_feed_item_send') OR failed_at IS NOT NULL
         OR deleted_at IS NOT NULL OR id < $3::uuid)
     ORDER BY id LIMIT $2`,
    [
      getMinUuidv7ForDate(cutoffAt),
      limit,
      getMinUuidv7ForDate(new Date(Math.max(0, cutoffAt.getTime() - PROFILE_EXTENSION_MS))),
    ],
  )
  return rows.map(row => ({ id: row.id }))
}
