import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function insertPostRevisionsForRetention(
  postId: string,
  ids: string[],
): Promise<void> {
  await write(sql`/* insertPostRevisionsForRetention */
    INSERT INTO post_revisions (id, post_id, revision_type)
    SELECT id, ${postId}::uuid, 'update'::revision_types FROM unnest(${ids}::uuid[]) AS id
  `)
}

export async function insertTopicRevisionsForRetention(
  topicId: string,
  ids: string[],
): Promise<void> {
  await write(sql`/* insertTopicRevisionsForRetention */
    INSERT INTO topic_revisions (id, topic_id, revision_type)
    SELECT id, ${topicId}::uuid, 'update'::revision_types FROM unnest(${ids}::uuid[]) AS id
  `)
}

export async function insertCommunityReviewChangesForRetention(
  communityId: string,
  postId: string,
  ids: string[],
): Promise<void> {
  await write(sql`/* insertCommunityReviewChangesForRetention */
    INSERT INTO community_post_review_changes (id, community_id, post_id, change_type, is_platform_override)
    SELECT id, ${communityId}::uuid, ${postId}::uuid, 'approve'::community_post_review_change_types, false
    FROM unnest(${ids}::uuid[]) AS id
  `)
}
