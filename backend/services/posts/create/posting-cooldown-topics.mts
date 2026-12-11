import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { Post, UpdatePostChanges } from '../types.mts'
import type { PostHashtagIntent } from '../update/hashtag-intent.mts'
import { postTypeCooldownApplies } from '@services/user-rate-limits/config'
import { POST_CONTENT_LIMITS_MAX_VALUES } from '@services/post-content-limits'
import { MAX_MANUAL_TAGS } from '@services/tag-limits'

// A hashtag may have one source each in the title, body and explicit categories.
const maxHashtagSources = MAX_MANUAL_TAGS * 3

export function postEditCooldownApplies(
  post: Post,
  changes: UpdatePostChanges,
  hashtagIntent?: PostHashtagIntent,
): boolean {
  return (
    ['discussion', 'experience'].includes(post.post_type) &&
    postTypeCooldownApplies(post.post_type) &&
    (changes.title !== undefined ||
      changes.markdown !== undefined ||
      changes.structured_data !== undefined ||
      (changes.categories?.length ?? 0) > 0 ||
      hashtagIntent?.change.op === 'add')
  )
}

function selectAuthoredTopics(postId: string, authorId: string) {
  return sql`
    (SELECT topic_id FROM post_explicit_topic_categories WHERE post_id = ${postId}
      LIMIT ${MAX_MANUAL_TAGS})
    UNION ALL
    (SELECT topic_id FROM post_experience_topics WHERE post_id = ${postId}
      LIMIT ${POST_CONTENT_LIMITS_MAX_VALUES.experience_topic_ids_max_items})
    UNION ALL
    (SELECT alias.topic_id
      FROM post_topic_alias_sources source
      JOIN topic_aliases alias ON alias.id = source.topic_alias_id
      WHERE source.post_id = ${postId}
        AND source.contributor_user_id = ${authorId}
        AND alias.topic_id IS NOT NULL
      LIMIT ${maxHashtagSources})`
}

export async function preparePostEditCooldown(
  query: TransactionQuery,
  post: Pick<Post, 'id' | 'post_type' | 'created_by_id'>,
  topicsMayChange: boolean,
) {
  const authorId = post.created_by_id
  if (!topicsMayChange || !authorId) return undefined
  const { rows } = await query<{ topic_id: string }>(
    sql`/* updatePost.cooldownPreviousTopics */ `.append(selectAuthoredTopics(post.id, authorId)),
  )
  return {
    authorId,
    postId: post.id,
    postType: post.post_type,
    rootId: null,
    query,
    previousTopicIds: rows.map(row => row.topic_id),
  }
}

// The oldest surviving source marks when this post first acquired the topic.
function topicAddedAt() {
  return sql`(SELECT LEAST(
    (SELECT prior.created_at FROM post_explicit_topic_categories prior
      WHERE prior.post_id = p.id AND prior.topic_id = incoming.topic_id LIMIT 1),
    (SELECT prior.created_at FROM post_experience_topics prior
      WHERE prior.post_id = p.id AND prior.topic_id = incoming.topic_id LIMIT 1),
    (SELECT source.created_at FROM post_topic_alias_sources source
      JOIN topic_aliases alias ON alias.id = source.topic_alias_id
      WHERE source.post_id = p.id
        AND source.contributor_user_id = p.created_by_id
        AND alias.topic_id = incoming.topic_id
      ORDER BY source.id ASC
      LIMIT 1)
  ) AS created_at)`
}

export async function findPreviousDiscussion(
  query: TransactionQuery,
  {
    authorId,
    postId,
    since,
    previousTopicIds,
  }: {
    authorId: string
    postId: string
    since: Date
    previousTopicIds: string[]
  },
): Promise<Date | null> {
  const { rows } = await query<{ created_at: Date }>(
    sql`/* createPost.cooldownDiscussion */
      WITH authored_topics AS (`
      .append(selectAuthoredTopics(postId, authorId))
      .append(sql`
      ), incoming_topics AS (
        SELECT topic_id FROM authored_topics WHERE topic_id <> ALL(${previousTopicIds}::uuid[])
      )
      SELECT matched.created_at
      -- no-mistakes-disable-next-line postgres-required-predicates -- Topic additions on older posts use the association timestamp. The indexed author is required across all post partitions.
      FROM posts p CROSS JOIN incoming_topics incoming
      CROSS JOIN LATERAL `)
      .append(topicAddedAt()).append(sql` matched
      WHERE p.created_by_id = ${authorId}
        AND p.post_type = 'discussion'
        AND p.id <> ${postId}
        AND matched.created_at >= ${since}
      ORDER BY matched.created_at DESC
      LIMIT 1`),
  )
  return rows[0]?.created_at ?? null
}

export async function findExperienceCooldown(
  query: TransactionQuery,
  {
    postId,
    authorId,
    previousTopicIds,
    weeklyGap,
    followUpGap,
    since,
  }: {
    postId: string
    authorId: string
    previousTopicIds: string[]
    weeklyGap: number
    followUpGap: number
    since: Date
  },
) {
  const { rows } = await query<{ created_at: Date; gap_seconds: number }>(
    sql`/* createPost.cooldownExperience */
      WITH authored_topics AS (`
      .append(selectAuthoredTopics(postId, authorId))
      .append(sql`
      ), incoming_topics AS (
        SELECT topic_id FROM authored_topics WHERE topic_id <> ALL(${previousTopicIds}::uuid[])
      ),
      incoming_experience AS (
        SELECT e.subject_individual_id, p.experience_series_id
        FROM experiences e JOIN posts p ON p.id = e.post_id
        WHERE e.post_id = ${postId} AND p.id = ${postId}
      ),
      series_topics AS (
        SELECT incoming.topic_id, report.subject_individual_id,
          report.experience_series_id <> ${postId} AND EXISTS (
            SELECT 1 FROM posts p CROSS JOIN LATERAL `)
      .append(topicAddedAt())
      .append(sql` matched
            WHERE p.experience_series_id = report.experience_series_id
              AND p.id >= fn_min_child_uuidv7(report.experience_series_id)
              AND p.id <> ${postId}
              AND matched.created_at IS NOT NULL
          ) AS applies_follow_up_gap
        FROM incoming_topics incoming CROSS JOIN incoming_experience report
      ),
      topic_gaps AS (
        SELECT topic_id, subject_individual_id, applies_follow_up_gap,
          CASE WHEN applies_follow_up_gap
            THEN ${followUpGap}::int ELSE ${weeklyGap}::int END AS gap_seconds
        FROM series_topics
      )
      SELECT latest.created_at, incoming.gap_seconds
      FROM topic_gaps incoming
      CROSS JOIN LATERAL (
        SELECT matched.created_at
        FROM experiences prior JOIN posts p ON p.id = prior.post_id
        CROSS JOIN LATERAL `)
      .append(topicAddedAt()).append(sql` matched
        WHERE prior.subject_individual_id = incoming.subject_individual_id
          AND prior.post_id <> ${postId}
          -- A report's subject is private to its author. The cooldown must not reveal the link.
          AND p.created_by_id = ${authorId}
          AND matched.created_at >= ${since}
        ORDER BY matched.created_at DESC
        LIMIT 1
      ) latest
      ORDER BY latest.created_at + make_interval(secs => incoming.gap_seconds) DESC
      LIMIT 1`),
  )
  return rows[0]
}
