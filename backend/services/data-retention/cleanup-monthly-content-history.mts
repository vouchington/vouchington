import type { TransactionQuery } from '@data-stores/psql'
import { lockRetentionPreservationAccounts } from '@data-stores/psql/retention-preservation-lock'
import { getMinUuidv7ForDate } from '@modules/utils'
import sql from 'sql-template-strings'
import type { ContentHistoryKind } from './cleanup-content-history-candidates.mts'

async function deleteExpiredPostRevisions(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  const { rowCount } = await query(
    `/* deleteExpiredPostRevisions */
     DELETE FROM post_revisions AS history
     WHERE history.id = ANY($1::uuid[]) AND history.id < $2::uuid`,
    [ids, getMinUuidv7ForDate(cutoff)],
  )
  return rowCount ?? 0
}

async function deleteExpiredTopicRevisions(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  const { rowCount } = await query(
    `/* deleteExpiredTopicRevisions */
     DELETE FROM topic_revisions AS history
     WHERE history.id = ANY($1::uuid[]) AND history.id < $2::uuid`,
    [ids, getMinUuidv7ForDate(cutoff)],
  )
  return rowCount ?? 0
}

async function deleteExpiredPostClearanceChanges(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  await lockRetentionPreservationAccounts(
    query,
    sql`SELECT history.post_author_user_id FROM post_clearance_changes AS history
        WHERE history.id = ANY(${ids}::uuid[])`,
  )
  const { rowCount } = await query(
    `/* deleteExpiredPostClearanceChanges */
     DELETE FROM post_clearance_changes AS history
     WHERE history.id = ANY($1::uuid[]) AND history.id < $2::uuid
       AND NOT EXISTS (
         SELECT 1 FROM user_legal_preservation_holds hold
         WHERE hold.account_user_id = history.post_author_user_id AND hold.released_at IS NULL
       )`,
    [ids, getMinUuidv7ForDate(cutoff)],
  )
  return rowCount ?? 0
}

async function deleteExpiredCommunityPostReviewChanges(
  query: TransactionQuery,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  await lockRetentionPreservationAccounts(
    query,
    sql`SELECT history.post_author_user_id FROM community_post_review_changes AS history
        WHERE history.id = ANY(${ids}::uuid[])`,
  )
  const { rowCount } = await query(
    `/* deleteExpiredCommunityPostReviewChanges */
     DELETE FROM community_post_review_changes AS history
     WHERE history.id = ANY($1::uuid[]) AND history.id < $2::uuid
       AND NOT EXISTS (
         SELECT 1 FROM user_legal_preservation_holds hold
         WHERE hold.account_user_id = history.post_author_user_id AND hold.released_at IS NULL
       )`,
    [ids, getMinUuidv7ForDate(cutoff)],
  )
  return rowCount ?? 0
}

export async function deleteExpiredContentHistory(
  query: TransactionQuery,
  kind: ContentHistoryKind,
  ids: string[],
  cutoff: Date,
): Promise<number> {
  switch (kind) {
    case 'post_revisions':
      return deleteExpiredPostRevisions(query, ids, cutoff)
    case 'topic_revisions':
      return deleteExpiredTopicRevisions(query, ids, cutoff)
    case 'post_clearance_changes':
      return deleteExpiredPostClearanceChanges(query, ids, cutoff)
    case 'community_post_review_changes':
      return deleteExpiredCommunityPostReviewChanges(query, ids, cutoff)
  }
}
