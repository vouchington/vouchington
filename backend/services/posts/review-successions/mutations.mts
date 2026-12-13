import sql from 'sql-template-strings'
import { buildPublicPostEligibilityFilter } from '@modules/feed-query-builders'
import type { TransactionQuery } from '@data-stores/psql/types'
import { recordPostPublicationChanges } from '@services/post-publication'
import type { ReviewSuccessionArchive, ReviewSuccessionRestoration } from './types.mts'

type ChangedTopicsByPost = Map<string, Set<string>>

/** Applies a planned handoff in two bounded SQL statements, then captures every changed post. */
export async function applyReviewSuccessionMutations(
  query: TransactionQuery,
  input: {
    archives: readonly ReviewSuccessionArchive[]
    restorations: readonly ReviewSuccessionRestoration[]
  },
): Promise<string[]> {
  const changedTopicsByPost = new Map<string, Set<string>>()
  const restoredPostIds = await restoreAutomaticPredecessors(query, input.restorations)
  for (const restoration of input.restorations) {
    if (!restoredPostIds.has(restoration.postId)) continue
    retainChangedTopics(
      changedTopicsByPost,
      restoration.postId,
      restoration.topicIds,
      restoration.successionTopicIds,
    )
  }
  const archivedPostIds = await archiveAutomaticPredecessors(query, input.archives)
  for (const archive of input.archives) {
    if (!archivedPostIds.has(archive.predecessorPostId)) continue
    retainChangedTopics(changedTopicsByPost, archive.predecessorPostId, archive.topicIds)
  }
  await recordPostPublicationChanges(
    query,
    'post_archived',
    [...changedTopicsByPost]
      .map(([postId, topicIds]) => ({ postId, impactedTopicIds: [...topicIds].toSorted() }))
      .toSorted((left, right) => left.postId.localeCompare(right.postId)),
  )
  return [...changedTopicsByPost.keys()].toSorted()
}

async function restoreAutomaticPredecessors(
  query: TransactionQuery,
  restorations: readonly ReviewSuccessionRestoration[],
): Promise<Set<string>> {
  if (restorations.length === 0) return new Set()
  const { rows } = await query<{ id: string }>(
    `/* restoreAutomaticReviewSuccessionPredecessors */
    WITH requested AS (
      SELECT post_id, succession_id
      FROM jsonb_to_recordset($1::jsonb) AS input(post_id uuid, succession_id uuid)
    ), terminalized AS (
      UPDATE review_successions succession
      SET automatically_restored_at = CURRENT_TIMESTAMP
      FROM requested
      WHERE succession.id = requested.succession_id
        AND succession.predecessor_post_id = requested.post_id
        AND succession.automatically_restored_at IS NULL
        AND succession.manual_override_at IS NULL
      RETURNING succession.predecessor_post_id, succession.predecessor_archived_at
    ), restored AS (
      UPDATE posts
      SET archived_at = NULL, archived_by_id = NULL
      FROM terminalized
      WHERE posts.id = terminalized.predecessor_post_id
        AND posts.archived_at = terminalized.predecessor_archived_at
      RETURNING posts.id
    ), revised AS (
      INSERT INTO post_revisions (post_id, revision_type, revised_by_id, changes)
      SELECT restored.id, 'update', NULL,
        jsonb_build_object('archived_at', jsonb_build_object(
          'before', to_jsonb(terminalized.predecessor_archived_at), 'after', NULL
        ))
      FROM restored
      JOIN terminalized ON terminalized.predecessor_post_id = restored.id
    )
    SELECT id FROM restored ORDER BY id`,
    [
      JSON.stringify(
        restorations.map(restoration => ({
          post_id: restoration.postId,
          succession_id: restoration.successionId,
        })),
      ),
    ],
  )
  return new Set(rows.map(row => row.id))
}

async function archiveAutomaticPredecessors(
  query: TransactionQuery,
  archives: readonly ReviewSuccessionArchive[],
): Promise<Set<string>> {
  if (archives.length === 0) return new Set()
  const records = archives.map(archive => ({
    predecessor_post_id: archive.predecessorPostId,
    successor_post_id: archive.successorPostId,
    author_user_id: archive.authorUserId,
    topic_ids: archive.topicIds,
  }))
  const statement = sql`/* archiveAutomaticReviewSuccessionPredecessors */
    WITH requested AS (
      SELECT predecessor_post_id, successor_post_id, author_user_id, topic_ids
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS input(
        predecessor_post_id uuid, successor_post_id uuid, author_user_id uuid, topic_ids uuid[]
      )
    ), archived AS (
      UPDATE posts
      SET archived_at = CURRENT_TIMESTAMP, archived_by_id = NULL
      FROM requested
      WHERE posts.id = requested.predecessor_post_id
        AND posts.archived_at IS NULL AND posts.deleted_at IS NULL
        AND posts.created_by_id = requested.author_user_id
        AND (SELECT array_agg(rating.topic_id ORDER BY rating.topic_id)
             FROM post_review_topic_ratings rating
             WHERE rating.post_id = posts.id) = requested.topic_ids
        AND EXISTS (
          SELECT 1 FROM posts successor
          WHERE successor.id = requested.successor_post_id
            AND successor.created_by_id = requested.author_user_id
            AND successor.root_post_id IS NULL
            AND `
  statement.append(buildPublicPostEligibilityFilter('successor', 'successor')).append(sql`
            AND (SELECT array_agg(rating.topic_id ORDER BY rating.topic_id)
                 FROM post_review_topic_ratings rating
                 WHERE rating.post_id = successor.id) = requested.topic_ids
        )
      RETURNING posts.id, posts.archived_at, requested.successor_post_id,
        requested.author_user_id, requested.topic_ids
    ), inserted AS (
      INSERT INTO review_successions (
        predecessor_post_id, successor_post_id, author_user_id, predecessor_archived_at
      )
      SELECT id, successor_post_id, author_user_id, archived_at
      FROM archived
      ORDER BY id ASC NULLS LAST, archived_at ASC NULLS LAST
      RETURNING id, predecessor_post_id
    ), inserted_topics AS (
      INSERT INTO review_succession_topics (review_succession_id, topic_id)
      SELECT inserted.id, topic_id
      FROM inserted
      JOIN archived ON archived.id = inserted.predecessor_post_id
      CROSS JOIN LATERAL unnest(archived.topic_ids) AS topic_id
    ), revised AS (
      INSERT INTO post_revisions (post_id, revision_type, revised_by_id, changes)
      SELECT archived.id, 'update', NULL,
        jsonb_build_object('archived_at', jsonb_build_object(
          'before', NULL, 'after', to_jsonb(archived.archived_at)
        ))
      FROM archived
    )
    SELECT archived.id AS predecessor_post_id
    FROM archived
    ORDER BY archived.id`)
  const { rows } = await query<{ predecessor_post_id: string }>(statement)
  return new Set(rows.map(row => row.predecessor_post_id))
}

function retainChangedTopics(
  changedTopicsByPost: ChangedTopicsByPost,
  postId: string,
  ...topicSets: readonly string[][]
): void {
  const topicIds = changedTopicsByPost.get(postId) ?? new Set<string>()
  for (const topicSet of topicSets) for (const topicId of topicSet) topicIds.add(topicId)
  changedTopicsByPost.set(postId, topicIds)
}
