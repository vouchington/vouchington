import { isSerializationFailure } from '@modules/utils/serialization-conflict'
import { cleanupUserOwnedCommunities } from './cleanup-user-communities.mts'
import type { UserPurgeCursor, UserPurgePageResult, UserPurgeResult } from './user-purge-types.mts'
import type { RetentionWorkBudget } from './work-budget.mts'
import { getDataRetentionLimits } from './config.mts'
import {
  beginTransaction,
  write,
  type QueryExecutor,
  type TransactionQuery,
} from '@data-stores/psql'
import {
  processAuthorDeletionPublicationBatch,
  assertAuthorDeletionDrainedPosts,
} from '@services/post-publication'
import sql from 'sql-template-strings'
import { cleanupUserPreservedRows } from './cleanup-user-preserved-rows.mts'
import onError from '@modules/on-error'
import { invalidate } from '@services/entity-cache/invalidate'
import type { CuratedAsideType } from '@services/curated-aside-items/types'

export async function cleanupSoftDeletedUser(
  targetId: string,
  cutoffDate: Date,
  lowerBoundDate?: Date,
  publicationBatchSize = getDataRetentionLimits().batchSize,
  budget: RetentionWorkBudget = { remainingRows: publicationBatchSize },
  cursor?: UserPurgeCursor,
): Promise<UserPurgePageResult> {
  if (budget.remainingRows === 0) return { deleted: 0, hasMore: true }
  // Ownership work already ends a page. Choose its isolation before BEGIN, then rediscover
  // candidates inside the transaction. Only a READ COMMITTED page may reach the final DELETE.
  const ownershipPage = cursor !== undefined || (await ownsCommunity(write, targetId))
  const run = async (): Promise<UserPurgeResult> => {
    await using query = await beginTransaction({ serializable: ownershipPage })
    if (
      !(await isEligibleSoftDeletedUserForFinalPurge(query, targetId, cutoffDate, lowerBoundDate))
    ) {
      await query.commit()
      return { deleted: 0, hasMore: false }
    }
    // The deletion drain captures the old username before completion clears it. The reconciler
    // retains the published author keys from the last receipt when final purge has only the user id.
    const publication = await processAuthorDeletionPublicationBatch(
      query,
      targetId,
      null,
      Math.min(publicationBatchSize, budget.remainingRows),
    )
    const remainingRows = budget.remainingRows - publication.processed
    if (publication.hasMore || remainingRows === 0) {
      await query.commit()
      budget.remainingRows = remainingRows
      return { deleted: 0, hasMore: true }
    }
    if (ownershipPage) {
      const page = await cleanupUserOwnedCommunities(
        query,
        targetId,
        Math.min(publicationBatchSize, remainingRows),
        cursor,
      )
      await query.commit()
      budget.remainingRows = remainingRows - page.processed
      await Promise.all(page.afterCommit.map(effect => effect().catch(onError)))
      return {
        deleted: 0,
        hasMore: true,
        ...(page.userPurge ? { userPurge: page.userPurge } : {}),
      }
    }
    budget.remainingRows = remainingRows
    // An ownership change after the probe must go through a serializable page before cascading.
    if (
      (await ownsCommunity(query, targetId)) ||
      (await cleanupUserPreservedRows(query, targetId, publicationBatchSize, budget))
    ) {
      await query.commit()
      return { deleted: 0, hasMore: true }
    }
    const { deleted, curatedAsideTypes } = await deletePurgedUser(
      query,
      targetId,
      cutoffDate,
      lowerBoundDate,
    )
    if (deleted === 0) {
      // A hold or lost eligibility arrived after the eligibility read: undo this page's stage deletes too.
      await query.rollback()
      return { deleted: 0, hasMore: true }
    }
    budget.remainingRows -= deleted
    await query.commit()
    // The delete cascades to the account's profile links and clears it as curator of aside items.
    // Evict only the curated lists that named it: an eviction also refuses refills for a while.
    await Promise.all([
      invalidate.profile_links(targetId),
      invalidate.curated_aside_items(...curatedAsideTypes),
    ])
    return { deleted, hasMore: false }
  }
  try {
    return await run()
  } catch (err) {
    if (!ownershipPage || !isSerializationFailure(err)) throw err
    console.info('data_retention_user_purge_serialization_deferred', { deferredPages: 1 })
    return {
      deleted: 0,
      hasMore: true,
      serializationDeferred: true,
      ...(cursor ? { userPurge: cursor } : {}),
    }
  }
}

async function ownsCommunity(query: QueryExecutor, userId: string): Promise<boolean> {
  const { rows } = await query(sql`/* cleanupSoftDeletedUser:ownsCommunity */
    SELECT 1 FROM community_members
    WHERE user_id = ${userId} AND role = 'owner' AND removed_at IS NULL
    LIMIT 1`)
  return rows.length > 0
}

/**
 * READ COMMITTED: every statement reads its own snapshot, so the retention window, open deletion
 * request, open hold and incomplete administrator refund are repeated in the DELETE after the account
 * lock is granted. Copyright purge reads the retained deletion time under the same account lock.
 */
async function deletePurgedUser(
  query: TransactionQuery,
  targetId: string,
  cutoffDate: Date,
  lowerBoundDate?: Date,
): Promise<{ deleted: number; curatedAsideTypes: CuratedAsideType[] }> {
  await assertAuthorDeletionDrainedPosts(query, targetId)
  // lock-reason: prevents: committing account purge under a newly placed legal hold; writer: account preservation hold placement.
  // The DELETE needs a snapshot taken after the user lock is granted.
  await query(sql`/* cleanupSoftDeletedUserBatch:lockUser */
    SELECT 1 FROM users WHERE id = ${targetId} FOR NO KEY UPDATE`)
  // Every part of the statement reads one snapshot, so `curated` still names this account.
  const { rows } = await query<{
    deleted: number
    curated_aside_types: CuratedAsideType[]
  }>(sql`/* cleanupSoftDeletedUserBatch:delete */
    WITH curated AS (
      SELECT DISTINCT aside_type::text AS aside_type FROM curated_aside_items
      WHERE created_by_id = ${targetId} AND deleted_at IS NULL
    ), removed AS (
      DELETE FROM users WHERE id = ${targetId}
        AND deleted_at < ${cutoffDate}
        AND (${lowerBoundDate ?? null}::timestamptz IS NULL OR deleted_at >= ${lowerBoundDate ?? null})
        AND NOT EXISTS (SELECT 1 FROM user_deletion_requests
          WHERE user_id = users.id AND completed_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM user_legal_preservation_holds preservation_hold
          WHERE preservation_hold.account_user_id = users.id
            AND preservation_hold.released_at IS NULL)
        AND NOT EXISTS (SELECT 1
          FROM membership_administrator_refund_operation_requests refund_request
          INNER JOIN membership_operations operation
            ON operation.id = refund_request.membership_operation_id
          INNER JOIN membership_lineage_bindings binding
            ON binding.id = operation.membership_lineage_binding_id
          WHERE binding.user_id = users.id AND operation.completed_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM community_members WHERE user_id = ${targetId})
        AND NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = ${targetId})
        AND NOT EXISTS (SELECT 1 FROM user_lists WHERE owner_user_id = ${targetId})
        AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = ${targetId})
      RETURNING id
    ), clocked AS (
      UPDATE retained_user_identities identity
      SET purged_at = clock_timestamp()
      FROM removed WHERE identity.id = removed.id
      RETURNING identity.id
    )
    SELECT count(*)::integer AS deleted,
      ARRAY(SELECT aside_type FROM curated) AS curated_aside_types
    FROM clocked`)
  return {
    deleted: rows[0]?.deleted ?? 0,
    curatedAsideTypes: rows[0]?.curated_aside_types ?? [],
  }
}

export async function isEligibleSoftDeletedUserForFinalPurge(
  query: QueryExecutor,
  targetId: string,
  cutoffDate: Date,
  lowerBoundDate?: Date,
): Promise<boolean> {
  // Grant mutations write entitlement effects with a users FK. Check eligibility without
  // prelocking that parent before cleanup writes the grants; DELETE takes the user lock last.
  const { rows } = await query<{ id: string }>(
    `/* cleanupSoftDeletedUserBatch: check target */
      SELECT id FROM users
      WHERE id = $1 AND deleted_at < $2
        AND ($3::timestamptz IS NULL OR deleted_at >= $3)
        AND NOT EXISTS (
          SELECT 1 FROM user_deletion_requests
          WHERE user_id = users.id AND completed_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1
          FROM membership_administrator_refund_operation_requests refund_request
          INNER JOIN membership_operations operation
            ON operation.id = refund_request.membership_operation_id
          INNER JOIN membership_lineage_bindings binding
            ON binding.id = operation.membership_lineage_binding_id
          WHERE binding.user_id = users.id AND operation.completed_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM user_legal_preservation_holds preservation_hold
          WHERE preservation_hold.account_user_id = users.id
            AND preservation_hold.released_at IS NULL
        )`,
    [targetId, cutoffDate, lowerBoundDate ?? null],
  )
  return rows.length > 0
}
