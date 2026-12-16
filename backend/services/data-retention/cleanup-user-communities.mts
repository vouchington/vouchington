import { readCommittedSuccessors, type TransactionQuery } from '@data-stores/psql'
import {
  lockUserPurgeOwnership,
  transferCommunitiesOwnershipForUserPurge,
} from '@services/communities/ownership-transfer-user-purge'
import { invalidateCommunityMemberUserMetrics } from '@services/communities/members/invalidate-user-metrics'
import { runSequentially } from '@modules/utils/run-sequentially'
import sql from 'sql-template-strings'
import { archiveUserOwnedCommunities } from './archive-user-owned-communities.mts'
import { readDataRetentionField } from './config.mts'
import {
  NO_MODERATOR_CURSOR,
  selectUserPurgeSuccessors,
  type PurgeSuccessorScan,
} from './select-user-purge-successors.mts'
import type { UserPurgeAfterCommit, UserPurgeCursor } from './user-purge-types.mts'

type Community = { id: string; name: string; slug: string }
type CommunityPage = {
  processed: number
  userPurge?: UserPurgeCursor
  afterCommit: UserPurgeAfterCommit[]
}

/**
 * Current owner roles, rather than immutable creator provenance, determine succession. A page costs a
 * fixed number of statements: successors are fenced in user-id order before any community is locked.
 */
export async function cleanupUserOwnedCommunities(
  query: TransactionQuery,
  userId: string,
  limit: number,
  cursor?: UserPurgeCursor,
): Promise<CommunityPage> {
  const pageLimit = Math.min(limit, readDataRetentionField('community_purge_batch_size'))
  const { rows: communities } =
    await query<Community>(sql`/* cleanupUserOwnedCommunities:candidates */
    SELECT community.id, community.name, community.slug
    FROM community_members owner JOIN communities community ON community.id = owner.community_id
    WHERE owner.user_id = ${userId} AND owner.role = 'owner' AND owner.removed_at IS NULL
      AND (${cursor?.communityId ?? null}::uuid IS NULL OR community.id = ${cursor?.communityId ?? null}::uuid)
    ORDER BY community.id LIMIT ${pageLimit}`)
  // A stale scope returns to global discovery before any owner memberships are removed.
  if (communities.length === 0) return { processed: 0, afterCommit: [] }
  const ids = communities.map(community => community.id)
  // Splitting the row budget keeps the page's total scan within `limit`; one community keeps it all.
  const pageSize = Math.max(
    1,
    Math.min(
      readDataRetentionField('community_moderator_scan_page_size'),
      Math.floor(limit / communities.length),
    ),
  )
  const afterModeratorId = cursor?.afterModeratorId ?? NO_MODERATOR_CURSOR
  let provisional = new Map<string, PurgeSuccessorScan>()
  let scans = new Map<string, PurgeSuccessorScan>()
  await runSequentially([
    async () =>
      (provisional = await selectUserPurgeSuccessors(
        query,
        userId,
        ids,
        pageSize,
        afterModeratorId,
      )),
    () =>
      lockUserPurgeOwnership(
        query,
        [...provisional.values()].flatMap(row =>
          row.userId ? [{ communityId: row.communityId, successorId: row.userId }] : [],
        ),
      ),
    // SERIALIZABLE pins the first scan. Use a fresh primary snapshot after the lifecycle
    // fences only to veto stale decisions, never to authorize a different successor.
    async () =>
      (scans = await selectUserPurgeSuccessors(
        readCommittedSuccessors,
        userId,
        ids,
        pageSize,
        afterModeratorId,
      )),
  ])

  const resume = (community: Community, id: string): UserPurgeCursor => ({
    userId,
    communityId: community.id,
    afterModeratorId: id,
  })
  let processed = 0
  let continuation: UserPurgeCursor | undefined
  const transfers: { community: Community; successorId: string; memberId: string }[] = []
  const toArchive: string[] = []
  for (const community of communities) {
    const row = provisional.get(community.id)!
    const current = scans.get(community.id)!
    processed += Math.max(1, row.scanned, current.scanned)
    if (
      row.userId !== current.userId ||
      row.memberId !== current.memberId ||
      row.scanned !== current.scanned ||
      row.lastId !== current.lastId
    ) {
      continuation = resume(community, afterModeratorId)
    } else if (row.userId && row.memberId) {
      transfers.push({ community, successorId: row.userId, memberId: row.memberId })
    } else if (row.scanned === pageSize && row.lastId) continuation = resume(community, row.lastId)
    else toArchive.push(community.id)
    if (continuation || processed >= limit) break
  }

  const transfer = await transferCommunitiesOwnershipForUserPurge(query, userId, transfers)
  const failed = transfers.find(({ community }) => !transfer.transferred.includes(community.id))
  // An account or role changed under the fences: keep the rest of this page eligible.
  if (failed) continuation = resume(failed.community, failed.memberId)
  const archivedIds = await archiveUserOwnedCommunities(query, userId, toArchive)

  const result: CommunityPage = { processed, afterCommit: [] }
  if (transfer.afterCommit) result.afterCommit.push(transfer.afterCommit)
  const touchedIds = [...archivedIds, ...transfer.transferred]
  if (touchedIds.length > 0) {
    const successorIds = transfers.flatMap(({ community, successorId }) =>
      transfer.transferred.includes(community.id) ? [successorId] : [],
    )
    // Settle the successor metrics effects once after the ownership page commits.
    result.afterCommit.push(async () => {
      await invalidateCommunityMemberUserMetrics(...successorIds)
    })
  }
  return continuation ? { ...result, userPurge: continuation } : result
}
