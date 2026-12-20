import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { NIL, MAX } from 'uuid'
import type { PrivateUser } from '@services/users/types'
import type { TopicMetrics } from './types.mts'
import { getTopicMetricsByAnyBatch } from './metrics-batch.mts'
import { buildViewerPostDiscoveryEligibilityFilter } from '@modules/feed-query-builders'
import {
  buildTopicViewerDiscussionCount,
  buildTopicViewerDiscussionInputs,
} from './metrics-viewer-discussions.mts'
import { getTopicsWorkLimit } from './work-limits.mts'
import {
  getProfileCountCap,
  profileCountProbeLimit,
  toCappedCount,
} from '@services/users/profile-count-cap'

export async function getTopicMetricsByAny(
  idOrSlug: string,
  options: QueryOptions = {},
): Promise<TopicMetrics | null> {
  const [metrics] = await getTopicMetricsByAnyBatch([idOrSlug], options)
  return metrics
}

export async function getTopicViewerCounts(
  currentUser: PrivateUser,
  topicId: string,
  options: QueryOptions = {},
): Promise<
  NonNullable<TopicMetrics['viewer_count']> & {
    count_capped: NonNullable<TopicMetrics['viewer_count_capped']>
  }
> {
  const rows = await readViewerCounts(currentUser, topicId, options)
  return viewerCounts(rows[0] ?? {})
}

export async function getTopicListViewerCounts(currentUser: PrivateUser, topicIds: string[]) {
  const rows = await readViewerCounts(currentUser, topicIds, {})
  return new Map(rows.map(row => [String(row.topic_id), viewerCounts(row)]))
}

async function readViewerCounts(
  currentUser: PrivateUser,
  input: string | string[],
  options: QueryOptions,
) {
  // A single topic can seek its indexes with a bound UUID. Lists correlate the
  // same bounded reads with each page ID in one statement.
  const topicId = typeof input === 'string' ? sql`${input}::uuid` : sql`page.topic_id`
  const cap = getProfileCountCap()
  const probeLimit = profileCountProbeLimit(cap)
  const inputCap = getTopicsWorkLimit('viewer_count_input_cap')
  const eligibility = buildViewerPostDiscoveryEligibilityFilter('candidate_post', 'root_post', {
    currentUserId: currentUser.id,
    isAdministrator: currentUser.roles.includes('administrator'),
  })
  const query =
    typeof input === 'string'
      ? sql`/* getTopicViewerCounts */ `
      : sql`/* getTopicListViewerCounts */
        SELECT page.topic_id, counts.*
        FROM unnest(${input}::uuid[]) AS page(topic_id)
        CROSS JOIN LATERAL (`
  query
    .append(sql`WITH `)
    .append(buildTopicViewerDiscussionInputs(topicId, inputCap))
    .append(sql`, viewer_review_inputs AS MATERIALIZED (
      SELECT post_id FROM post_review_topic_ratings
      WHERE (topic_id, post_id) >= (`)
    .append(topicId)
    .append(sql`, ${NIL}::uuid)
        AND (topic_id, post_id) <= (`)
    .append(topicId)
    .append(sql`, ${MAX}::uuid)
      ORDER BY topic_id, post_id LIMIT ${inputCap}
    ), viewer_experience_inputs AS MATERIALIZED (
      SELECT post_id FROM post_experience_topics
      WHERE (topic_id, post_id) >= (`)
    .append(topicId)
    .append(sql`, ${NIL}::uuid)
        AND (topic_id, post_id) <= (`)
    .append(topicId).append(sql`, ${MAX}::uuid)
      ORDER BY topic_id, post_id LIMIT ${inputCap}
    )
      SELECT
        (SELECT COUNT(*) >= ${inputCap} FROM viewer_alias_inputs)
          OR (SELECT COUNT(*) >= ${inputCap} FROM viewer_direct_inputs)
          OR (SELECT COUNT(*) >= ${inputCap} FROM viewer_alias_relation_inputs)
          AS discussions_input_capped,
        (SELECT COUNT(*) >= ${inputCap} FROM viewer_review_inputs) AS reviews_input_capped,
        (SELECT COUNT(*) >= ${inputCap} FROM viewer_experience_inputs)
          AS experiences_input_capped,
        (
        `)
  query.append(buildTopicViewerDiscussionCount(probeLimit, eligibility)).append(sql`
        ) AS count__discussions,
        (
          SELECT COUNT(*)::bigint FROM (
          SELECT candidate_post.id
          FROM posts candidate_post
          JOIN posts root_post
            ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
          JOIN viewer_review_inputs input ON input.post_id = candidate_post.id
          WHERE candidate_post.post_type = 'review'
            AND `)
  query.append(eligibility).append(sql`
          LIMIT ${probeLimit}
          ) counted_posts
        ) AS count__reviews,
        (
          SELECT COUNT(*)::bigint FROM (
          SELECT candidate_post.id
          FROM posts candidate_post
          JOIN posts root_post
            ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
          JOIN viewer_experience_inputs input ON input.post_id = candidate_post.id
          WHERE candidate_post.post_type = 'experience'
            AND `)
  query.append(eligibility).append(sql`
          LIMIT ${probeLimit}
          ) counted_posts
        ) AS count__experiences
    `)
  if (Array.isArray(input)) query.append(sql`) counts`)
  const { rows } = await read(query, options)
  return rows
}

function viewerCounts(row: Record<string, unknown>) {
  const cap = getProfileCountCap()
  const discussions = toCappedCount(row.count__discussions as string, cap)
  const reviews = toCappedCount(row.count__reviews as string, cap)
  const experiences = toCappedCount(row.count__experiences as string, cap)
  return {
    discussions: discussions.count,
    reviews: reviews.count,
    experiences: experiences.count,
    count_capped: {
      discussions: discussions.capped || row.discussions_input_capped === true,
      reviews: reviews.capped || row.reviews_input_capped === true,
      experiences: experiences.capped || row.experiences_input_capped === true,
    },
  }
}
